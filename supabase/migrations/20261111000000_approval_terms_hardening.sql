-- =====================================================================
-- 1) Trainers wait for an admin to approve them before coaching anyone
-- 2) Per-trainer terms set by an admin: platform fee, payout hold, rank (minimum or fixed)
-- 3) Security review fixes
--    - a suspended or not-yet-approved coach loses access to client data at the database,
--      not only in the app (a session token stays valid for up to an hour after a ban)
--    - a coach whose client was moved away cannot read or post in the old chat
--    - a coach cannot switch an ended coaching relationship back on
--    - the new coach can manage supplements / programs / meal plans the previous coach wrote
--    - file paths must sit in the owner's folder; free-text columns have length limits
-- รันต่อจาก 20261110000000_admin.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) APPROVAL
-- ---------------------------------------------------------------------
alter table public.profiles
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles (id) on delete set null,
  add column erased_at   timestamptz;
-- everyone who is already on the platform keeps working
update public.profiles set approved_at = created_at where approved_at is null;

-- the signed-in account may act: not suspended, and a trainer has been approved
create or replace function public.account_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.suspended_at is null
      and (p.role::text <> 'trainer' or p.approved_at is not null)
  );
$$;

create or replace function public.is_pending_trainer()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role::text = 'trainer' and p.approved_at is null and p.suspended_at is null
  );
$$;

-- new trainers start unapproved; their invite code works once approved
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role    public.user_role;
  v_code    text;
  v_trainer uuid;
begin
  -- sign-up can only create trainers or clients; anything else (including 'admin') becomes a client
  v_role := case when new.raw_user_meta_data ->> 'role' = 'trainer'
                 then 'trainer'::public.user_role else 'client'::public.user_role end;

  insert into public.profiles (id, role, full_name, invite_code, approved_at)
  values (
    new.id,
    v_role,
    left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80),
    case when v_role = 'trainer' then public.generate_invite_code() end,
    case when v_role = 'trainer' then null else now() end
  );

  if v_role = 'client' then
    v_code := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
    if v_code <> '' then
      select id into v_trainer from public.profiles
      where invite_code = v_code and role = 'trainer' and suspended_at is null and approved_at is not null;
      if v_trainer is not null then
        insert into public.coaching_relationships (trainer_id, client_id)
        values (v_trainer, new.id)
        on conflict do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.join_trainer(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_trainer uuid;
  v_rel     uuid;
begin
  if public.my_role() is distinct from 'client' or not public.account_active() then
    raise exception 'เฉพาะบัญชีลูกค้าเท่านั้นที่ใช้รหัสเชิญได้';
  end if;
  if exists (select 1 from public.coaching_relationships
             where client_id = auth.uid() and status = 'active') then
    raise exception 'บัญชีนี้มีเทรนเนอร์อยู่แล้ว';
  end if;

  select id into v_trainer from public.profiles
  where invite_code = upper(trim(coalesce(p_code, ''))) and role = 'trainer' and suspended_at is null and approved_at is not null;
  if v_trainer is null then
    raise exception 'ไม่พบรหัสเชิญนี้';
  end if;

  insert into public.coaching_relationships (trainer_id, client_id, status)
  values (v_trainer, auth.uid(), 'active')
  on conflict (trainer_id, client_id) do update set status = 'active', started_at = now()
  returning id into v_rel;
  return v_rel;
end $$;

create or replace function public.request_payout(p_amount int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_bank  public.trainer_bank_accounts;
  v_avail bigint;
  v_id    uuid;
begin
  if public.my_role() is distinct from 'trainer' then
    raise exception 'เฉพาะบัญชีเทรนเนอร์';
  end if;
  if not public.account_active() then
    raise exception 'บัญชีถูกระงับหรือยังไม่ได้รับอนุมัติ ติดต่อผู้ดูแลระบบ';
  end if;
  if p_amount is null or p_amount < 30000 then
    raise exception 'ถอนขั้นต่ำ 300 บาท';
  end if;
  perform pg_advisory_xact_lock(hashtext('payout:' || auth.uid()::text));
  select * into v_bank from public.trainer_bank_accounts where trainer_id = auth.uid();
  if not found then
    raise exception 'ยังไม่ได้เพิ่มบัญชีรับเงิน';
  end if;
  select available into v_avail from public.trainer_balance(auth.uid());
  if p_amount > v_avail then
    raise exception 'ยอดถอนเกินยอดที่ถอนได้';
  end if;
  insert into public.payouts (trainer_id, amount_satang, bank_code, account_last4)
  values (auth.uid(), p_amount, v_bank.bank_code, v_bank.account_last4)
  returning id into v_id;
  return v_id;
end $$;

-- what an applicant tells the admin (written by the trainer while waiting; read by the trainer and the server)
create table public.trainer_applications (
  trainer_id       uuid primary key references public.profiles (id) on delete cascade,
  certification    text not null check (length(trim(certification)) between 2 and 200),
  experience_years int not null check (experience_years between 0 and 60),
  specialties      text check (length(specialties) <= 300),
  social_url       text check (length(social_url) <= 300 and social_url ~* '^https?://\S+$'),
  about            text check (length(about) <= 1000),
  submitted_at     timestamptz not null default now()
);
create or replace function public.trainer_applications_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT'
     or (new.certification, new.experience_years, new.specialties, new.social_url, new.about)
        is distinct from (old.certification, old.experience_years, old.specialties, old.social_url, old.about) then
    new.submitted_at := now();
  end if;
  return new;
end $$;
create trigger trainer_applications_touch before insert or update on public.trainer_applications
  for each row execute function public.trainer_applications_touch();

alter table public.trainer_applications enable row level security;
create policy "applications: trainer reads own" on public.trainer_applications
  for select to authenticated using (trainer_id = (select auth.uid()));
create policy "applications: pending trainer writes" on public.trainer_applications
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_pending_trainer());
create policy "applications: pending trainer edits" on public.trainer_applications
  for update to authenticated
  using (trainer_id = (select auth.uid()) and public.is_pending_trainer())
  with check (trainer_id = (select auth.uid()) and public.is_pending_trainer());
revoke insert, update, delete on public.trainer_applications from anon, authenticated;
grant insert (trainer_id, certification, experience_years, specialties, social_url, about) on public.trainer_applications to authenticated;
-- trainer_id is listed because PostgREST upserts SET every posted column (RLS pins it to auth.uid())
grant update (trainer_id, certification, experience_years, specialties, social_url, about) on public.trainer_applications to authenticated;

-- ---------------------------------------------------------------------
-- 2) PER-TRAINER TERMS (written by the server only; the trainer reads their own)
--    rank_mode floor = at least this rank (performance can still lift it), fixed = exactly this rank
--    applied while until is empty or today ≤ until; locked on each payment when the client pays
-- ---------------------------------------------------------------------
create table public.trainer_terms (
  trainer_id uuid primary key references public.profiles (id) on delete cascade,
  fee_pct    numeric(4, 1) check (fee_pct between 0 and 50),
  hold_days  int check (hold_days between 0 and 30),
  rank       text check (rank in ('bronze', 'silver', 'gold', 'platinum')),
  rank_mode  text not null default 'floor' check (rank_mode in ('floor', 'fixed')),
  until      date,
  note       text check (length(note) <= 300),          -- internal, not shown to the trainer
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (num_nonnulls(fee_pct, hold_days, rank) > 0)
);
alter table public.trainer_terms enable row level security;
create policy "terms: trainer reads own" on public.trainer_terms
  for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.trainer_terms from anon, authenticated;
grant select (trainer_id, fee_pct, hold_days, rank, rank_mode, until) on public.trainer_terms to authenticated;

-- ---------------------------------------------------------------------
-- 3) ACCESS FOLLOWS AN ACTIVE, APPROVED, UNSUSPENDED COACH
-- ---------------------------------------------------------------------
-- every "trainer manages / reads" policy goes through this function
create or replace function public.is_trainer_of(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    join public.profiles t on t.id = r.trainer_id
    where r.trainer_id = auth.uid() and r.client_id = p_client and r.status = 'active'
      and t.suspended_at is null and t.approved_at is not null
  );
$$;

-- reading a thread: the client keeps their own history; a coach only while coaching that client
create or replace function public.is_relationship_member(p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.id = p_relationship
      and (r.client_id = auth.uid()
           or (r.trainer_id = auth.uid() and r.status = 'active' and public.account_active()))
  );
$$;

-- posting (messages, chat pictures): only in an active relationship, by an active account
create or replace function public.can_post_in_thread(p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.id = p_relationship and r.status = 'active' and auth.uid() in (r.trainer_id, r.client_id)
  ) and public.account_active();
$$;

create or replace function public.is_trainer_in_thread(p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coaching_relationships r where r.id = p_relationship and r.trainer_id = auth.uid() and r.status = 'active');
$$;

drop policy "messages: members send" on public.messages;
create policy "messages: members send" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.can_post_in_thread(relationship_id)
    and (report_id is null or public.report_in_thread(report_id, relationship_id))
    and (not renew_invite or public.is_trainer_in_thread(relationship_id))
  );

drop policy "chat-images: members upload" on storage.objects;
create policy "chat-images: members upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-images'
    and public.can_post_in_thread(public.try_uuid((storage.foldername(name))[1]))
  );

-- relationships change only through join_trainer() and the admin back office
-- (before: a coach could switch an ended relationship back to active and regain access)
drop policy "relationships: trainer updates status" on public.coaching_relationships;
revoke update on public.coaching_relationships from authenticated;

-- the current coach can manage what a previous coach wrote (inserts still carry the author)
drop policy "supplements: trainer manages" on public.supplements;
create policy "supplements: trainer reads" on public.supplements
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "supplements: trainer adds" on public.supplements
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));
create policy "supplements: trainer edits" on public.supplements
  for update to authenticated using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));
create policy "supplements: trainer deletes" on public.supplements
  for delete to authenticated using (public.is_trainer_of(client_id));

drop policy "programs: trainer manages" on public.programs;
create policy "programs: trainer reads" on public.programs
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "programs: trainer adds" on public.programs
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));
create policy "programs: trainer edits" on public.programs
  for update to authenticated using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));
create policy "programs: trainer deletes" on public.programs
  for delete to authenticated using (public.is_trainer_of(client_id));
revoke update on public.programs from authenticated;
grant update (title, notes, start_date, end_date, period) on public.programs to authenticated;

drop policy "meal_plans: trainer manages" on public.meal_plans;
create policy "meal_plans: trainer reads" on public.meal_plans
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "meal_plans: trainer adds" on public.meal_plans
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));
create policy "meal_plans: trainer edits" on public.meal_plans
  for update to authenticated using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));
create policy "meal_plans: trainer deletes" on public.meal_plans
  for delete to authenticated using (public.is_trainer_of(client_id));
revoke update on public.meal_plans from authenticated;
grant update (title, notes, start_date, end_date, period, target_calories, target_protein_g, target_carbs_g, target_fat_g) on public.meal_plans to authenticated;

-- a workout's program must belong to the same client (no hanging days on someone else's program)
create or replace function public.workouts_same_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.programs p where p.id = new.program_id and p.client_id = new.client_id) then
    raise exception 'โปรแกรมไม่ตรงกับลูกค้า';
  end if;
  return new;
end $$;
create trigger workouts_same_client before insert or update of program_id, client_id on public.workouts
  for each row execute function public.workouts_same_client();
create or replace function public.meals_same_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.meal_plans p where p.id = new.meal_plan_id and p.client_id = new.client_id) then
    raise exception 'แผนอาหารไม่ตรงกับลูกค้า';
  end if;
  return new;
end $$;
create trigger meals_same_client before insert or update of meal_plan_id, client_id on public.meals
  for each row execute function public.meals_same_client();

-- ---------------------------------------------------------------------
-- 4) FILES IN THE OWNER'S FOLDER + TEXT LIMITS
--    NOT VALID: checked for every new or changed row, existing rows are left as they are
-- ---------------------------------------------------------------------
create or replace function public.path_in_folder(p_path text, p_folder uuid)
returns boolean language sql immutable set search_path = '' as $$
  select p_path is null or (split_part(p_path, '/', 1) = p_folder::text and position('..' in p_path) = 0 and length(p_path) <= 300);
$$;
alter table public.form_checks add constraint form_checks_video_in_folder check (public.path_in_folder(video_path, client_id)) not valid;
alter table public.meal_logs   add constraint meal_logs_photo_in_folder  check (public.path_in_folder(photo_path, client_id)) not valid;
alter table public.body_logs   add constraint body_logs_photo_in_folder  check (public.path_in_folder(photo_path, client_id)) not valid;
alter table public.messages    add constraint messages_image_in_thread   check (public.path_in_folder(image_path, relationship_id)) not valid;

alter table public.profiles            add constraint profiles_text_len    check (length(full_name) <= 100 and length(phone) <= 30 and length(avatar_url) <= 500) not valid;
alter table public.messages            add constraint messages_body_len    check (length(body) <= 4000) not valid;
alter table public.form_check_comments add constraint fc_comments_body_len check (length(body) <= 2000) not valid;
alter table public.form_checks         add constraint form_checks_text_len check (length(exercise_name) <= 120 and length(client_note) <= 1000 and length(summary) <= 2000) not valid;
alter table public.meal_logs           add constraint meal_logs_text_len   check (length(client_note) <= 1000 and length(trainer_feedback) <= 2000) not valid;
alter table public.workout_checkins    add constraint checkins_note_len    check (length(client_note) <= 1000) not valid;
alter table public.programs            add constraint programs_text_len    check (length(title) <= 120 and length(notes) <= 2000) not valid;
alter table public.workouts            add constraint workouts_text_len    check (length(title) <= 120 and length(notes) <= 1000) not valid;
alter table public.workout_exercises   add constraint exercises_text_len   check (length(name) <= 120 and length(reps) <= 30 and length(tempo) <= 30 and length(notes) <= 500) not valid;
alter table public.meal_plans          add constraint meal_plans_text_len  check (length(title) <= 120 and length(notes) <= 2000) not valid;
alter table public.meals               add constraint meals_text_len       check (length(name) <= 120 and length(description) <= 500) not valid;

-- ---------------------------------------------------------------------
-- 5) BACK OFFICE (server only)
-- ---------------------------------------------------------------------
create or replace function public.admin_assign_trainer(p_client uuid, p_trainer uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_rel uuid;
begin
  if not exists (select 1 from public.profiles where id = p_client and role::text = 'client' and erased_at is null) then
    raise exception 'ไม่พบบัญชีลูกค้า';
  end if;
  if p_trainer is null then
    update public.coaching_relationships set status = 'ended' where client_id = p_client and status = 'active';
    return null;
  end if;
  if not exists (select 1 from public.profiles where id = p_trainer and role::text = 'trainer' and suspended_at is null and approved_at is not null) then
    raise exception 'ไม่พบบัญชีเทรนเนอร์ หรือเทรนเนอร์ถูกระงับ/ยังไม่ได้รับอนุมัติ';
  end if;
  update public.coaching_relationships set status = 'ended'
  where client_id = p_client and status = 'active' and trainer_id <> p_trainer;
  insert into public.coaching_relationships (trainer_id, client_id, status)
  values (p_trainer, p_client, 'active')
  on conflict (trainer_id, client_id) do update set status = 'active', started_at = now()
  returning id into v_rel;
  return v_rel;
end $$;

create or replace function public.admin_erase_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'ไม่พบบัญชี';
  end if;
  if exists (select 1 from public.profiles where id = p_user and role::text = 'admin') then
    raise exception 'ลบบัญชีผู้ดูแลระบบจากหน้านี้ไม่ได้';
  end if;
  delete from public.client_intakes where client_id = p_user;
  delete from public.lab_results where client_id = p_user;
  delete from public.bp_logs where client_id = p_user;
  delete from public.med_entries where client_id = p_user;
  delete from public.body_logs where client_id = p_user;
  delete from public.meal_logs where client_id = p_user;
  delete from public.form_checks where client_id = p_user;
  delete from public.supplement_logs where client_id = p_user;
  delete from public.supplements where client_id = p_user;
  delete from public.progress_reports where client_id = p_user;
  delete from public.programs where client_id = p_user;      -- workouts, exercises and logs go with them
  delete from public.meal_plans where client_id = p_user;    -- meals go with them
  delete from public.messages where sender_id = p_user;
  delete from public.trainer_bank_accounts where trainer_id = p_user;
  delete from public.trainer_applications where trainer_id = p_user;
  delete from public.trainer_terms where trainer_id = p_user;
  delete from public.flag_snoozes where trainer_id = p_user or client_id = p_user;
  update public.coaching_relationships set status = 'ended' where (client_id = p_user or trainer_id = p_user) and status = 'active';
  update public.profiles
    set full_name = 'ผู้ใช้ที่ลบข้อมูลแล้ว', phone = null, avatar_url = null, invite_code = null,
        suspended_at = coalesce(suspended_at, now()), suspended_reason = 'ลบข้อมูลตามคำขอ (PDPA)', erased_at = now()
    where id = p_user;
end $$;

-- the list gains approval state; 'pending' lists trainers waiting for approval
drop function public.admin_user_list(text, text, text, int, int);
create function public.admin_user_list(
  p_search text default null, p_role text default null, p_status text default null, p_limit int default 50, p_offset int default 0
)
returns table (
  id uuid, role text, full_name text, email text, phone text, created_at timestamptz, last_sign_in_at timestamptz,
  suspended_at timestamptz, approved_at timestamptz, erased_at timestamptz, trainer_id uuid, trainer_name text, client_count int,
  package_name text, package_tier text, period_end timestamptz, total bigint
)
language sql stable security definer set search_path = '' as $$
  with base as (
    select p.id, p.role::text as role, p.full_name, u.email::text as email, p.phone, p.created_at, u.last_sign_in_at, p.suspended_at,
      p.approved_at, p.erased_at, rel.trainer_id, tp.full_name as trainer_name,
      (select count(*)::int from public.coaching_relationships c where c.trainer_id = p.id and c.status = 'active') as client_count,
      s.package_name, s.package_tier, s.period_end
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.coaching_relationships rel on rel.client_id = p.id and rel.status = 'active'
    left join public.profiles tp on tp.id = rel.trainer_id
    left join lateral (
      select k.name as package_name, k.tier as package_tier, x.current_period_end as period_end
      from public.subscriptions x join public.packages k on k.id = x.package_id
      where x.client_id = p.id and x.status = 'active' and x.current_period_start <= now() and x.current_period_end > now()
      order by x.current_period_start desc limit 1
    ) s on true
    where (p_role is null or p.role::text = p_role)
      and (p_status is null
           or (p_status = 'suspended' and p.suspended_at is not null)
           or (p_status = 'active' and p.suspended_at is null and p.approved_at is not null)
           or (p_status = 'pending' and p.role::text = 'trainer' and p.approved_at is null and p.suspended_at is null)
           or (p_status = 'no_trainer' and p.role::text = 'client' and rel.trainer_id is null and p.erased_at is null)
           or (p_status = 'no_package' and p.role::text = 'client' and s.package_name is null and p.erased_at is null))
      and (coalesce(trim(p_search), '') = ''
           or p.full_name ilike '%' || trim(p_search) || '%'
           or u.email ilike '%' || trim(p_search) || '%'
           or p.phone ilike '%' || trim(p_search) || '%'
           or p.invite_code = upper(trim(p_search)))
  )
  select b.*, count(*) over () as total
  from base b
  order by (b.role = 'trainer' and b.approved_at is null and b.suspended_at is null) desc, b.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.admin_overview()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'trainers', (select count(*) from public.profiles where role::text = 'trainer' and suspended_at is null and approved_at is not null),
    'trainers_pending', (select count(*) from public.profiles where role::text = 'trainer' and suspended_at is null and approved_at is null),
    'clients', (select count(*) from public.profiles where role::text = 'client' and suspended_at is null),
    'suspended', (select count(*) from public.profiles where suspended_at is not null and erased_at is null),
    'new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days' and role::text <> 'admin'),
    'no_trainer', (select count(*) from public.profiles p where p.role::text = 'client' and p.suspended_at is null
                     and not exists (select 1 from public.coaching_relationships c join public.profiles t on t.id = c.trainer_id
                                     where c.client_id = p.id and c.status = 'active' and t.suspended_at is null)),
    'active_subs', (select count(distinct s.client_id) from public.subscriptions s
                      where s.status = 'active' and s.current_period_start <= now() and s.current_period_end > now()),
    'athlete_subs', (select count(distinct s.client_id) from public.subscriptions s join public.packages k on k.id = s.package_id
                      where k.tier = 'athlete' and s.status = 'active' and s.current_period_start <= now() and s.current_period_end > now()),
    'expiring_14d', (select count(distinct s.client_id) from public.subscriptions s
                      where s.status = 'active' and s.current_period_start <= now() and s.current_period_end > now()
                        and s.current_period_end <= now() + interval '14 days'
                        and not exists (select 1 from public.subscriptions n where n.client_id = s.client_id and n.status = 'active'
                                          and n.current_period_start >= s.current_period_end)),
    'payouts_processing', (select count(*) from public.payouts where status = 'processing'),
    'payouts_processing_satang', (select coalesce(sum(amount_satang), 0) from public.payouts where status = 'processing'),
    'form_checks_pending', (select count(*) from public.form_checks where status = 'pending'),
    'pending_payments_24h', (select count(*) from public.payments where status = 'pending' and created_at >= now() - interval '1 day')
  );
$$;

revoke execute on function public.admin_user_list(text, text, text, int, int) from public, anon, authenticated;
revoke execute on function public.admin_assign_trainer(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.admin_erase_user(uuid) from public, anon, authenticated;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_user_list(text, text, text, int, int) to service_role;
grant execute on function public.admin_assign_trainer(uuid, uuid) to service_role;
grant execute on function public.admin_erase_user(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;
grant select, insert, update, delete on public.trainer_terms to service_role;
grant select, insert, update, delete on public.trainer_applications to service_role;

-- ---------------------------------------------------------------------
-- 6) PROFILE COLUMNS OTHER USERS MAY READ
--    a client could read their coach's suspension reason (and the reverse) through the API;
--    the reason is now only for the account itself (my_suspension_reason) and the back office
-- ---------------------------------------------------------------------
revoke select on public.profiles from anon, authenticated;
grant select (id, role, full_name, avatar_url, phone, invite_code, created_at, updated_at, approved_at, suspended_at, erased_at)
  on public.profiles to authenticated;

create or replace function public.my_suspension_reason()
returns text language sql stable security definer set search_path = '' as $$
  select suspended_reason from public.profiles where id = auth.uid();
$$;

-- =====================================================================
-- 7) FOLLOW-UP FROM THE INDEPENDENT REVIEW
-- =====================================================================

-- ---------------------------------------------------------------------
-- 7a) DRUGS AND HORMONES STAY OUT OF EVERYTHING A COACH PRESCRIBES
--     before: a plain word list, beaten by brand names ("Sustanon", "Deca"), slang ("Test E", "Var"),
--     look-alike letters (Cyrillic е), invisible characters, and by typing the drug into a meal or an exercise.
--     now: text is normalised first, the list covers brands/esters/slang, and plans are checked too.
--     The same list lives in src/lib/supps.ts (isRestricted / isDrugName) for instant feedback in the form.
-- ---------------------------------------------------------------------
create or replace function public.substance_text(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(translate(
    regexp_replace(normalize(coalesce(p, ''), NFKC),
      '[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤﻿]', '', 'g'),
    'АВЕКМНОРСТХаеорсухіІјЈѕЅԁӏΑΒΕΗΙΚΜΝΟΡΤΧΥΖαεικνορτυχ',
    'ABEKMHOPCTXaeopcyxiIjJsSdlABEHIKMNOPTXYZaeikvoptux'));
$$;

-- specific drugs, hormones, peptides, SARMs, esters and their slang: never in a supplement list, plan, meal or exercise
create or replace function public.is_drug_name(p text)
returns boolean language sql immutable set search_path = '' as $$
  with t as (select public.substance_text(p) as s)
  select regexp_replace(s, '[^a-z0-9ก-๙]+', '', 'g') ~ (
           'testosteron|เทสโทสเตอโรน|nandrolon|durabolin|trenbolon|boldenon|equipoise|oxandrolon|anavar|stanozolol|winstrol'
        || '|dianabol|methandrostenolon|methandienon|oxymetholon|anadrol|masteron|drostanolon|primobolan|methenolon|turinabol'
        || '|sustanon|proviron|mesterolon|superdrol|methasteron|halotestin|fluoxymesteron|ostarine|mk2866|ligandrol|lgd4033'
        || '|rad140|testolone|yk11|cardarine|gw501516|mk677|ibutamoren|clenbuterol|เคลนบู|somatropin|growthhormone|โกรทฮอร์โมน'
        || '|bpc157|tb500|ipamorelin|cjc1295|ghrp|hexarelin|sermorelin|tesamorelin|igf1|igflr3|aod9604|kisspeptin'
        || '|clomid|clomiphen|tamoxifen|nolvadex|anastrozol|arimidex|letrozol|femara|exemestan|aromasin|raloxifen|cabergolin|dostinex'
        || '|dinitrophenol|ephedrin|อีเฟดรีน|liothyronin|cytomel|levothyroxin|thyroxin|semaglutid|ozempic|wegovy|rybelsus|tirzepatid'
        || '|mounjaro|zepbound|retatrutid|liraglutid|saxenda|cagrilintid|dulaglutid|trulicity|furosemid|lasix|spironolacton'
        || '|hydrochlorothiazid|sibutramin|phentermin|enanthat|cypionat|decanoat|propionat|undecanoat|isocaproat'
        || '|ซัสตานอน|ซัสทานอน|อนาวาร์|วินสตรอล|โปรวิรอน|คลอมิด|โนวาเด็กซ์|เซมากลูไทด์|โอเซมปิก'
       )
      or (' ' || regexp_replace(s, '[^a-z0-9ก-๙]+', ' ', 'g') || ' ') ~ (
           '\y(tren|dbol|clen|hgh|hcg|hmg|dnp|sarms?|deca|primo|winny|npp|tbol|trt|igf)\y'
        || '|\ytest ?(e|c|p|cyp|prop|enan|enth|sus|[1-9]00|250)\y'
       )
  from t;
$$;

-- the supplement list is stricter: also no generic drug/hormone words, injections or thyroid shorthand
create or replace function public.is_restricted_substance(p text)
returns boolean language sql immutable set search_path = '' as $$
  with t as (select public.substance_text(p) as s)
  select public.is_drug_name(p)
      or regexp_replace(s, '[^a-z0-9ก-๙]+', '', 'g') ~ (
           'steroid|สเตียรอยด์|anabolic|อนาบอลิก|insulin|อินซูลิน|hormone|ฮอร์โมน|diuretic|ยาขับปัสสาวะ|ยาลดความอ้วน|ฉีด|inject|intramuscular'
         )
      or (' ' || regexp_replace(s, '[^a-z0-9ก-๙]+', ' ', 'g') || ' ') ~ '\y(var|t3|t4|im|subq)\y'
  from t;
$$;
-- (the supplements_otc_only constraint already calls is_restricted_substance(), so it uses the new rules)

alter table public.meals             add constraint meals_no_drugs     check (not public.is_drug_name(name || ' ' || coalesce(description, ''))) not valid;
alter table public.workout_exercises add constraint exercises_no_drugs check (not public.is_drug_name(name || ' ' || coalesce(notes, '') || ' ' || coalesce(tempo, ''))) not valid;
alter table public.workouts          add constraint workouts_no_drugs  check (not public.is_drug_name(title || ' ' || coalesce(notes, ''))) not valid;
alter table public.programs          add constraint programs_no_drugs  check (not public.is_drug_name(title || ' ' || coalesce(notes, ''))) not valid;
alter table public.meal_plans        add constraint meal_plans_no_drugs check (not public.is_drug_name(title || ' ' || coalesce(notes, ''))) not valid;

-- ---------------------------------------------------------------------
-- 7b) USERS WRITE ONLY THEIR OWN COLUMNS (no forged timestamps, scores, coach feedback or read marks)
--     a client could insert clips dated days ago, already "reviewed" or carrying fake coach feedback,
--     which also skewed the coach's service score and so the fee locked on payments
-- ---------------------------------------------------------------------
revoke insert on public.form_checks from authenticated;
grant insert (client_id, exercise_name, video_path, client_note) on public.form_checks to authenticated;
revoke insert on public.meal_logs from authenticated;
grant insert (client_id, meal_id, log_date, photo_path, client_note) on public.meal_logs to authenticated;
revoke insert on public.messages from authenticated;
grant insert (relationship_id, sender_id, body, image_path, report_id, renew_invite) on public.messages to authenticated;
revoke insert on public.form_check_comments from authenticated;
grant insert (form_check_id, author_id, body, video_time_seconds) on public.form_check_comments to authenticated;
revoke insert on public.med_notes from authenticated;
grant insert (med_id, client_id, author_id, body, ask) on public.med_notes to authenticated;

-- the review / feedback / read time is the database's clock, not the browser's
create or replace function public.stamp_review_times()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'form_checks' then
    new.reviewed_at := case when new.status = 'reviewed' then coalesce(case when old.status = 'reviewed' then old.reviewed_at end, now()) end;
  elsif tg_table_name = 'meal_logs' then
    new.feedback_at := case when new.trainer_feedback is null then null
                            when new.trainer_feedback is distinct from old.trainer_feedback or old.feedback_at is null then now()
                            else old.feedback_at end;
  elsif tg_table_name = 'messages' then
    new.read_at := case when new.read_at is null then null else coalesce(old.read_at, now()) end;
  end if;
  return new;
end $$;
create trigger form_checks_review_time before update on public.form_checks for each row execute function public.stamp_review_times();
create trigger meal_logs_feedback_time before update on public.meal_logs for each row execute function public.stamp_review_times();
create trigger messages_read_time before update on public.messages for each row execute function public.stamp_review_times();

-- monthly reports are written by the server, which works out the numbers itself (src/actions/reports.ts);
-- a coach could otherwise post made-up progress figures straight to the API
drop policy "reports: trainer sends to own client" on public.progress_reports;
revoke insert on public.progress_reports from authenticated;

-- a former coach no longer deletes notes on a client they don't coach
drop policy "med_notes: author deletes" on public.med_notes;
create policy "med_notes: author deletes" on public.med_notes
  for delete to authenticated using (author_id = (select auth.uid()) and (client_id = (select auth.uid()) or public.is_trainer_of(client_id)));
drop policy "fc_comments: author deletes" on public.form_check_comments;
create policy "fc_comments: author deletes" on public.form_check_comments
  for delete to authenticated using (author_id = (select auth.uid()) and public.can_view_form_check(form_check_id));

-- ---------------------------------------------------------------------
-- 7c) CLEAN OLD ROWS, THEN ENFORCE THE LIMITS ON EVERY ROW
--     (a NOT VALID check would make an old over-long row impossible to update, e.g. "mark as read")
-- ---------------------------------------------------------------------
update public.profiles set full_name = left(full_name, 100) where length(full_name) > 100;
update public.profiles set phone = null where length(phone) > 30;
update public.profiles set avatar_url = null where length(avatar_url) > 500;
update public.messages set body = left(body, 4000) where length(body) > 4000;
update public.form_check_comments set body = left(body, 2000) where length(body) > 2000;
update public.form_checks set exercise_name = left(exercise_name, 120), client_note = left(client_note, 1000), summary = left(summary, 2000)
  where length(exercise_name) > 120 or length(client_note) > 1000 or length(summary) > 2000;
update public.meal_logs set client_note = left(client_note, 1000), trainer_feedback = left(trainer_feedback, 2000)
  where length(client_note) > 1000 or length(trainer_feedback) > 2000;
update public.workout_checkins set client_note = left(client_note, 1000) where length(client_note) > 1000;
update public.programs set title = left(title, 120), notes = left(notes, 2000) where length(title) > 120 or length(notes) > 2000;
update public.workouts set title = left(title, 120), notes = left(notes, 1000) where length(title) > 120 or length(notes) > 1000;
update public.workout_exercises set name = left(name, 120), reps = left(reps, 30), tempo = left(tempo, 30), notes = left(notes, 500)
  where length(name) > 120 or length(reps) > 30 or length(tempo) > 30 or length(notes) > 500;
update public.meal_plans set title = left(title, 120), notes = left(notes, 2000) where length(title) > 120 or length(notes) > 2000;
update public.meals set name = left(name, 120), description = left(description, 500) where length(name) > 120 or length(description) > 500;
-- file paths pointing outside the owner's folder were never made by the app: drop the reference (or the row, when the file is the row)
update public.body_logs set photo_path = null where not public.path_in_folder(photo_path, client_id);
update public.messages set image_path = null where not public.path_in_folder(image_path, relationship_id) and length(trim(coalesce(body, ''))) > 0;
delete from public.messages where not public.path_in_folder(image_path, relationship_id);
delete from public.meal_logs where not public.path_in_folder(photo_path, client_id);
delete from public.form_checks where not public.path_in_folder(video_path, client_id);

alter table public.form_checks         validate constraint form_checks_video_in_folder;
alter table public.meal_logs           validate constraint meal_logs_photo_in_folder;
alter table public.body_logs           validate constraint body_logs_photo_in_folder;
alter table public.messages            validate constraint messages_image_in_thread;
alter table public.profiles            validate constraint profiles_text_len;
alter table public.messages            validate constraint messages_body_len;
alter table public.form_check_comments validate constraint fc_comments_body_len;
alter table public.form_checks         validate constraint form_checks_text_len;
alter table public.meal_logs           validate constraint meal_logs_text_len;
alter table public.workout_checkins    validate constraint checkins_note_len;
alter table public.programs            validate constraint programs_text_len;
alter table public.workouts            validate constraint workouts_text_len;
alter table public.workout_exercises   validate constraint exercises_text_len;
alter table public.meal_plans          validate constraint meal_plans_text_len;
alter table public.meals               validate constraint meals_text_len;

-- ---------------------------------------------------------------------
-- 7d) A COACH'S FEE STAYS BETWEEN THE COACH AND THE PLATFORM
--     clients read their own payments without fee_pct / hold_days; coaches read their earnings through my_earnings()
-- ---------------------------------------------------------------------
revoke select on public.payments from anon, authenticated;
grant select (id, subscription_id, client_id, amount_satang, currency, provider, status, paid_at, created_at, trainer_id)
  on public.payments to authenticated;

create or replace function public.my_earnings(p_limit int default 100)
returns table (id uuid, client_id uuid, client_name text, amount_satang int, status public.payment_status, paid_at timestamptz, fee_pct numeric, hold_days int)
language sql stable security definer set search_path = '' as $$
  select p.id, p.client_id, c.full_name, p.amount_satang, p.status, p.paid_at, p.fee_pct, p.hold_days
  from public.payments p left join public.profiles c on c.id = p.client_id
  where p.trainer_id = auth.uid() and p.status = 'succeeded'
  order by p.paid_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

-- ---------------------------------------------------------------------
-- 7e) ONLY ACTIVE CLIENTS UPLOAD CLIENT FILES; EX-CLIENTS NO LONGER SEE A FORMER COACH'S DETAILS
-- ---------------------------------------------------------------------
drop policy "media: client uploads to own folder" on storage.objects;
create policy "media: client uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos', 'medical-docs')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.my_role() = 'client' and public.account_active()
  );

create or replace function public.is_client_of(p_trainer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.client_id = auth.uid() and r.trainer_id = p_trainer and r.status = 'active'
  );
$$;
