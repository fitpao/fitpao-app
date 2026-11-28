-- =====================================================================
-- Admin back office
--   role 'admin' (never from sign-up: set by SQL, see README), suspended accounts,
--   an audit log of every admin action and every look at health data,
--   and server-only functions the admin pages call with the secret key.
-- รันต่อจาก 20261109000000_athlete_upgrade.sql
--
-- Admin pages use the secret key on the server after checking the role, so there are no
-- admin RLS policies: browsers (anon/authenticated) cannot call anything in this file
-- except what is noted.
-- =====================================================================

alter type public.user_role add value if not exists 'admin';

alter table public.profiles
  add column suspended_at     timestamptz,
  add column suspended_reason text check (length(suspended_reason) <= 300);
-- users still update only full_name, avatar_url, phone (column grant in the first migration)

create table public.admin_audit (
  id          bigint generated always as identity primary key,
  admin_id    uuid references public.profiles (id) on delete set null,
  action      text not null check (length(action) between 1 and 60),
  target_type text not null check (length(target_type) between 1 and 30),
  target_id   text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index admin_audit_time_idx on public.admin_audit (created_at desc);
create index admin_audit_target_idx on public.admin_audit (target_type, target_id, created_at desc);
alter table public.admin_audit enable row level security;   -- no policies: server only
revoke all on public.admin_audit from anon, authenticated;

-- the log is append-only, even for the server
create or replace function public.admin_audit_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'บันทึกการใช้งานแก้ไขหรือลบไม่ได้';
end $$;
create trigger admin_audit_no_change before update or delete on public.admin_audit
  for each row execute function public.admin_audit_append_only();

-- ---------------------------------------------------------------------
-- suspended accounts: a suspended coach's invite code stops working and they cannot withdraw
-- (login itself is blocked by banning the user in Supabase Auth from the admin page)
-- ---------------------------------------------------------------------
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

  insert into public.profiles (id, role, full_name, invite_code)
  values (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when v_role = 'trainer' then public.generate_invite_code() end
  );

  if v_role = 'client' then
    v_code := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
    if v_code <> '' then
      select id into v_trainer from public.profiles
      where invite_code = v_code and role = 'trainer' and suspended_at is null;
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
  if public.my_role() is distinct from 'client' then
    raise exception 'เฉพาะบัญชีลูกค้าเท่านั้นที่ใช้รหัสเชิญได้';
  end if;
  if exists (select 1 from public.coaching_relationships
             where client_id = auth.uid() and status = 'active') then
    raise exception 'บัญชีนี้มีเทรนเนอร์อยู่แล้ว';
  end if;

  select id into v_trainer from public.profiles
  where invite_code = upper(trim(p_code)) and role = 'trainer' and suspended_at is null;
  if v_trainer is null then
    raise exception 'ไม่พบรหัสเชิญนี้';
  end if;

  insert into public.coaching_relationships (trainer_id, client_id, status)
  values (v_trainer, auth.uid(), 'active')
  on conflict (trainer_id, client_id) do update set status = 'active'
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
  if exists (select 1 from public.profiles where id = auth.uid() and suspended_at is not null) then
    raise exception 'บัญชีถูกระงับ ติดต่อผู้ดูแลระบบ';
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

-- ---------------------------------------------------------------------
-- server-only functions (secret key). Revoked from browsers below.
-- ---------------------------------------------------------------------

-- users with their sign-in email, coach, package and status; searchable and paged
create or replace function public.admin_user_list(
  p_search text default null, p_role text default null, p_status text default null, p_limit int default 50, p_offset int default 0
)
returns table (
  id uuid, role text, full_name text, email text, phone text, created_at timestamptz, last_sign_in_at timestamptz,
  suspended_at timestamptz, trainer_id uuid, trainer_name text, client_count int, package_name text, package_tier text,
  period_end timestamptz, total bigint
)
language sql stable security definer set search_path = '' as $$
  with base as (
    select p.id, p.role::text as role, p.full_name, u.email::text as email, p.phone, p.created_at, u.last_sign_in_at, p.suspended_at,
      rel.trainer_id, tp.full_name as trainer_name,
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
           or (p_status = 'active' and p.suspended_at is null)
           or (p_status = 'no_trainer' and p.role::text = 'client' and rel.trainer_id is null)
           or (p_status = 'no_package' and p.role::text = 'client' and s.package_name is null))
      and (coalesce(trim(p_search), '') = ''
           or p.full_name ilike '%' || trim(p_search) || '%'
           or u.email ilike '%' || trim(p_search) || '%'
           or p.phone ilike '%' || trim(p_search) || '%'
           or p.invite_code = upper(trim(p_search)))
  )
  select b.*, count(*) over () as total
  from base b
  order by b.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
$$;

-- sign-in details for one user
create or replace function public.admin_user_auth(p_user uuid)
returns table (email text, created_at timestamptz, last_sign_in_at timestamptz, email_confirmed_at timestamptz, banned_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.email::text, u.created_at, u.last_sign_in_at, u.email_confirmed_at, u.banned_until from auth.users u where u.id = p_user;
$$;

-- move a client to another coach in one step (the old relationship is ended, history is kept)
create or replace function public.admin_assign_trainer(p_client uuid, p_trainer uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_rel uuid;
begin
  if not exists (select 1 from public.profiles where id = p_client and role::text = 'client') then
    raise exception 'ไม่พบบัญชีลูกค้า';
  end if;
  if p_trainer is null then
    update public.coaching_relationships set status = 'ended' where client_id = p_client and status = 'active';
    return null;
  end if;
  if not exists (select 1 from public.profiles where id = p_trainer and role::text = 'trainer' and suspended_at is null) then
    raise exception 'ไม่พบบัญชีเทรนเนอร์ หรือเทรนเนอร์ถูกระงับ';
  end if;
  update public.coaching_relationships set status = 'ended'
  where client_id = p_client and status = 'active' and trainer_id <> p_trainer;
  insert into public.coaching_relationships (trainer_id, client_id, status)
  values (p_trainer, p_client, 'active')
  on conflict (trainer_id, client_id) do update set status = 'active', started_at = now()
  returning id into v_rel;
  return v_rel;
end $$;

-- PDPA erasure on request: removes personal and health data, keeps payment records (required for accounts),
-- suspends the account. Storage files and the sign-in email are removed by the server action.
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
  update public.coaching_relationships set status = 'ended' where (client_id = p_user or trainer_id = p_user) and status = 'active';
  update public.profiles
    set full_name = 'ผู้ใช้ที่ลบข้อมูลแล้ว', phone = null, avatar_url = null, invite_code = null,
        suspended_at = coalesce(suspended_at, now()), suspended_reason = 'ลบข้อมูลตามคำขอ (PDPA)'
    where id = p_user;
end $$;

-- numbers for the overview page
create or replace function public.admin_overview()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'trainers', (select count(*) from public.profiles where role::text = 'trainer' and suspended_at is null),
    'clients', (select count(*) from public.profiles where role::text = 'client' and suspended_at is null),
    'suspended', (select count(*) from public.profiles where suspended_at is not null),
    'new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days' and role::text <> 'admin'),
    'no_trainer', (select count(*) from public.profiles p where p.role::text = 'client' and p.suspended_at is null
                     and not exists (select 1 from public.coaching_relationships c where c.client_id = p.id and c.status = 'active')),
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
revoke execute on function public.admin_user_auth(uuid) from public, anon, authenticated;
revoke execute on function public.admin_assign_trainer(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.admin_erase_user(uuid) from public, anon, authenticated;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_user_list(text, text, text, int, int) to service_role;
grant execute on function public.admin_user_auth(uuid) to service_role;
grant execute on function public.admin_assign_trainer(uuid, uuid) to service_role;
grant execute on function public.admin_erase_user(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;
grant select, insert on public.admin_audit to service_role;
