-- =====================================================================
-- แก้ข้อมูล (README 6.43): the admin fixes any record a support case touches, safely.
--   * the admin types their password again first (the server checks it and opens 10 minutes here: admin_stepups)
--   * only listed columns of listed tables (admin_edit_level); keys, money trails, documents and secrets are not listed
--   * every change has a reason (10+ characters) and keeps the values before and after (admin_data_edits)
--   * money, a role, a payment or pack state and the login e-mail wait for a second admin, never the same one;
--     if the record moved before the approval, nothing is applied. With one admin only (no one to approve) these
--     apply at once like the rest; the rule turns itself on when a second active admin exists (admin_two_needed)
--   * any applied change can be put back (a new change with the old values, by the same rules)
--   * the changes trainers and gyms made themselves (self_edits) can be put back too
-- Run after 20261208010000_self_edits.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.admin_stepups (
  admin_id uuid primary key references public.profiles (id) on delete cascade,
  until    timestamptz not null
);
alter table public.admin_stepups enable row level security;
drop policy if exists "admin_stepups: own" on public.admin_stepups;
create policy "admin_stepups: own" on public.admin_stepups for select to authenticated using (admin_id = (select auth.uid()));
revoke all on public.admin_stepups from anon, authenticated;
grant select on public.admin_stepups to authenticated;
grant select, insert, update, delete on public.admin_stepups to service_role;

create or replace function public.admin_stepped_up()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.my_role() = 'admin' and exists (select 1 from public.admin_stepups s where s.admin_id = (select auth.uid()) and s.until > now());
$$;

-- a second admin is needed only when there is one: two or more admins not suspended (no switch to turn it off)
create or replace function public.admin_two_needed()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.profiles p where p.role = 'admin' and p.suspended_at is null) >= 2;
$$;
revoke execute on function public.admin_two_needed() from public, anon, authenticated;

-- what may be edited: 'direct' (now) or 'two' (a second admin approves); anything else: no
create or replace function public.admin_edit_level(p_table text, p_col text)
returns text language sql immutable set search_path = '' as $$
  select case p_table || '.' || p_col
    when 'profiles.full_name' then 'direct' when 'profiles.phone' then 'direct' when 'profiles.role' then 'two'
    when 'auth_email.email' then 'two'
    when 'coach_profiles.headline' then 'direct' when 'coach_profiles.about' then 'direct' when 'coach_profiles.experience_years' then 'direct'
    when 'coach_profiles.specialties' then 'direct' when 'coach_profiles.social_url' then 'direct'
    when 'onsite_profiles.headline' then 'direct' when 'onsite_profiles.about' then 'direct' when 'onsite_profiles.specialties' then 'direct'
    when 'onsite_profiles.listed' then 'direct' when 'onsite_profiles.mobile_area' then 'direct' when 'onsite_profiles.mobile_radius_km' then 'direct'
    when 'onsite_profiles.mobile_fee_satang' then 'two' when 'onsite_profiles.own_rate' then 'two' when 'onsite_profiles.own_trial' then 'two'
    when 'onsite_profiles.admin_rate' then 'two' when 'onsite_profiles.admin_trial' then 'two' when 'onsite_profiles.own_monthly' then 'two' when 'onsite_profiles.admin_monthly' then 'two'
    when 'gyms.name' then 'direct' when 'gyms.area' then 'direct' when 'gyms.address' then 'direct' when 'gyms.maps_url' then 'direct'
    when 'gyms.open_hours' then 'direct' when 'gyms.amenities' then 'direct' when 'gyms.about' then 'direct' when 'gyms.status' then 'direct'
    when 'gyms.paused' then 'direct' when 'gyms.trainer_policy' then 'direct' when 'gyms.partner' then 'two' when 'gyms.counter_price_satang' then 'two'
    when 'subscriptions.status' then 'two' when 'subscriptions.current_period_start' then 'two' when 'subscriptions.current_period_end' then 'two'
    when 'session_packs.expires_on' then 'direct' when 'session_packs.sessions' then 'two' when 'session_packs.refunded_sessions' then 'two'
    when 'session_packs.status' then 'two' when 'session_packs.price_satang' then 'two' when 'session_packs.total_satang' then 'two'
    when 'onsite_sessions.starts_at' then 'direct' when 'onsite_sessions.trainer_note' then 'direct' when 'onsite_sessions.status' then 'two'
    when 'client_intakes.age' then 'direct' when 'client_intakes.height_cm' then 'direct' when 'client_intakes.weight_kg' then 'direct'
    when 'client_intakes.body_fat_pct' then 'direct' when 'client_intakes.conditions' then 'direct' when 'client_intakes.medications' then 'direct'
    when 'client_intakes.surgeries' then 'direct' when 'client_intakes.emergency_name' then 'direct' when 'client_intakes.emergency_phone' then 'direct'
    when 'client_intakes.dislikes' then 'direct' when 'client_intakes.allergy_other' then 'direct' when 'client_intakes.meals_per_day' then 'direct'
    when 'client_intakes.days_per_week' then 'direct'
    when 'meal_plans.title' then 'direct' when 'meal_plans.start_date' then 'direct' when 'meal_plans.end_date' then 'direct' when 'meal_plans.notes' then 'direct'
    when 'meal_plans.target_calories' then 'direct' when 'meal_plans.target_protein_g' then 'direct' when 'meal_plans.target_carbs_g' then 'direct' when 'meal_plans.target_fat_g' then 'direct'
    when 'meals.name' then 'direct' when 'meals.description' then 'direct' when 'meals.scheduled_date' then 'direct' when 'meals.calories' then 'direct'
    when 'meals.protein_g' then 'direct' when 'meals.carbs_g' then 'direct' when 'meals.fat_g' then 'direct'
    when 'workouts.scheduled_date' then 'direct' when 'workouts.title' then 'direct' when 'workouts.notes' then 'direct' when 'workouts.is_rest_day' then 'direct'
    when 'body_logs.log_date' then 'direct' when 'body_logs.weight_kg' then 'direct' when 'body_logs.body_fat_pct' then 'direct'
    when 'body_logs.muscle_kg' then 'direct' when 'body_logs.waist_cm' then 'direct' when 'body_logs.hip_cm' then 'direct' when 'body_logs.note' then 'direct'
    when 'supplements.name' then 'direct' when 'supplements.dose' then 'direct' when 'supplements.note' then 'direct' when 'supplements.active' then 'direct'
    when 'payments.amount_satang' then 'two' when 'payments.status' then 'two' when 'payments.receipt_name' then 'two'
    when 'payouts.status' then 'two' when 'payouts.provider_ref' then 'two' when 'payouts.failure_reason' then 'direct'
  end;
$$;
-- each table's key column
create or replace function public.admin_edit_key(p_table text)
returns text language sql immutable set search_path = '' as $$
  select case p_table
    when 'coach_profiles' then 'trainer_id' when 'onsite_profiles' then 'trainer_id' when 'client_intakes' then 'client_id'
    when 'auth_email' then 'id'
    when 'profiles' then 'id' when 'gyms' then 'id' when 'subscriptions' then 'id' when 'session_packs' then 'id' when 'onsite_sessions' then 'id'
    when 'meal_plans' then 'id' when 'meals' then 'id' when 'workouts' then 'id' when 'body_logs' then 'id' when 'supplements' then 'id'
    when 'payments' then 'id' when 'payouts' then 'id'
  end;
$$;
revoke execute on function public.admin_edit_level(text, text) from public, anon;
revoke execute on function public.admin_edit_key(text) from public, anon;
grant execute on function public.admin_edit_level(text, text) to authenticated;
grant execute on function public.admin_edit_key(text) to authenticated;

create table if not exists public.admin_data_edits (
  id          uuid primary key default gen_random_uuid(),
  at          timestamptz not null default now(),
  by_admin    uuid not null references public.profiles (id),
  table_name  text not null check (length(table_name) <= 40),
  row_id      uuid not null,
  title       text check (length(title) <= 200),
  -- [{col, before, after}]
  changes     jsonb not null check (jsonb_typeof(changes) = 'array' and jsonb_array_length(changes) between 1 and 40),
  reason      text not null check (length(trim(reason)) between 10 and 300),
  sensitive   boolean not null default false,
  status      text not null check (status in ('applied', 'pending', 'rejected', 'withdrawn', 'stale', 'reverted')),
  decided_by  uuid references public.profiles (id),
  decided_at  timestamptz,
  revert_of   uuid references public.admin_data_edits (id)
);
create index if not exists admin_data_edits_at_idx on public.admin_data_edits (at desc);
create unique index if not exists admin_data_edits_one_pending on public.admin_data_edits (table_name, row_id) where status = 'pending';
alter table public.admin_data_edits enable row level security;
drop policy if exists "admin_data_edits: admins read" on public.admin_data_edits;
create policy "admin_data_edits: admins read" on public.admin_data_edits for select to authenticated using (public.my_role() = 'admin');
revoke all on public.admin_data_edits from anon, authenticated;
grant select on public.admin_data_edits to authenticated;
grant select, insert, update on public.admin_data_edits to service_role;

-- one row as json (the login e-mail lives in auth.users)
create or replace function public.admin_row(p_table text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_table = 'auth_email' then
    select jsonb_build_object('id', u.id, 'email', u.email) into r from auth.users u where u.id = p_id;
    return r;
  end if;
  if public.admin_edit_key(p_table) is null then raise exception 'แก้ข้อมูลนี้ไม่ได้'; end if;
  execute format('select to_jsonb(t) from public.%I t where %I = $1', p_table, public.admin_edit_key(p_table)) into r using p_id;
  return r;
end $$;
revoke execute on function public.admin_row(text, uuid) from public, anon, authenticated;

-- write the after-values of an edit (the login e-mail is changed by the server with the auth API instead)
create or replace function public.admin_apply(e public.admin_data_edits)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cols text;
  after jsonb := '{}'::jsonb;
  c jsonb;
begin
  if e.table_name = 'auth_email' then return; end if;
  for c in select * from jsonb_array_elements(e.changes) loop
    after := after || jsonb_build_object(c->>'col', c->'after');
  end loop;
  select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(after) k;
  execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where %I = $2',
    e.table_name, cols, cols, e.table_name, public.admin_edit_key(e.table_name)) using after, e.row_id;
  insert into public.admin_audit (admin_id, action, target_type, target_id, detail)
  values (coalesce(e.decided_by, e.by_admin), case when e.revert_of is null then 'data_edit' else 'data_revert' end, 'data', e.table_name || ':' || e.row_id,
          jsonb_build_object('edit', e.id, 'fields', (select jsonb_agg(x->>'col') from jsonb_array_elements(e.changes) x), 'reason', e.reason, 'asked_by', e.by_admin));
  if e.revert_of is not null then update public.admin_data_edits set status = 'reverted' where id = e.revert_of; end if;
end $$;
revoke execute on function public.admin_apply(public.admin_data_edits) from public, anon, authenticated;

-- an admin changes fields of one row: checked, kept, applied now — or held for a second admin
create or replace function public.admin_edit(p_table text, p_id uuid, p_patch jsonb, p_reason text, p_title text default null, p_revert_of uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  row_now jsonb;
  k text;
  lvl text;
  changes jsonb := '[]'::jsonb;
  sens boolean := false;
  e public.admin_data_edits;
  norm jsonb;
  two boolean := public.admin_two_needed();
begin
  if not public.admin_stepped_up() then raise exception 'ยืนยันรหัสผ่านก่อนแก้ข้อมูล'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'ใส่เหตุผลอย่างน้อย 10 ตัวอักษร'; end if;
  if jsonb_typeof(p_patch) <> 'object' then raise exception 'ไม่มีค่าที่จะแก้'; end if;
  row_now := public.admin_row(p_table, p_id);
  if row_now is null then raise exception 'ไม่พบรายการนี้'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if public.admin_edit_level(p_table, k) is null then raise exception 'แก้ช่อง %.% ไม่ได้', p_table, k; end if;
  end loop;
  -- each value as the column holds it (a time, a number, a list), so before/after compare the same way later
  if p_table = 'auth_email' then norm := p_patch;
  else execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', p_table) into norm using p_patch;
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    lvl := public.admin_edit_level(p_table, k);
    if (row_now->k) is distinct from (norm->k) then
      changes := changes || jsonb_build_array(jsonb_build_object('col', k, 'before', row_now->k, 'after', norm->k));
      sens := sens or (lvl = 'two' and two);
    end if;
  end loop;
  if jsonb_array_length(changes) = 0 then raise exception 'ยังไม่ได้แก้อะไร'; end if;
  if exists (select 1 from public.admin_data_edits x where x.table_name = p_table and x.row_id = p_id and x.status = 'pending') then
    raise exception 'รายการนี้มีการแก้ที่รออนุมัติอยู่ ตัดสินอันนั้นก่อน';
  end if;
  insert into public.admin_data_edits (by_admin, table_name, row_id, title, changes, reason, sensitive, status, revert_of)
  values (me, p_table, p_id, left(p_title, 200), changes, trim(p_reason), sens, case when sens then 'pending' else 'applied' end, p_revert_of)
  returning * into e;
  if not sens then perform public.admin_apply(e); end if;
  -- the login e-mail is Auth's: the server changes it with the auth API when it applies
  return jsonb_build_object('id', e.id, 'status', e.status, 'row_id', p_id,
    'email', case when p_table = 'auth_email' and e.status = 'applied' then e.changes->0->>'after' end);
end $$;

-- a second admin approves or turns down; data that moved meanwhile is not applied
create or replace function public.admin_decide_edit(p_edit uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  e public.admin_data_edits;
  row_now jsonb;
  c jsonb;
begin
  if not public.admin_stepped_up() then raise exception 'ยืนยันรหัสผ่านก่อนอนุมัติ'; end if;
  select * into e from public.admin_data_edits where id = p_edit for update;
  if not found or e.status <> 'pending' then raise exception 'ไม่มีคำขอนี้แล้ว'; end if;
  -- held while there were two admins; with one left, that one may decide
  if e.by_admin = me and public.admin_two_needed() then raise exception 'ต้องเป็นแอดมินอีกคน ไม่ใช่คนที่ขอแก้'; end if;
  if not p_approve then
    update public.admin_data_edits set status = 'rejected', decided_by = me, decided_at = now() where id = p_edit;
    return jsonb_build_object('status', 'rejected', 'by', e.by_admin);
  end if;
  row_now := public.admin_row(e.table_name, e.row_id);
  for c in select * from jsonb_array_elements(e.changes) loop
    if row_now is null or (row_now->(c->>'col')) is distinct from (c->'before') then
      update public.admin_data_edits set status = 'stale', decided_by = me, decided_at = now() where id = p_edit;
      return jsonb_build_object('status', 'stale', 'by', e.by_admin);
    end if;
  end loop;
  update public.admin_data_edits set status = 'applied', decided_by = me, decided_at = now() where id = p_edit returning * into e;
  perform public.admin_apply(e);
  return jsonb_build_object('status', 'applied', 'by', e.by_admin, 'table', e.table_name, 'row_id', e.row_id,
    'email', case when e.table_name = 'auth_email' then e.changes->0->>'after' end);
end $$;

create or replace function public.admin_withdraw_edit(p_edit uuid)
returns boolean language sql security definer set search_path = '' as $$
  with u as (update public.admin_data_edits set status = 'withdrawn', decided_at = now()
             where id = p_edit and status = 'pending' and by_admin = (select auth.uid()) and public.my_role() = 'admin' returning 1)
  select exists (select 1 from u);
$$;

-- put an applied change back: a new change with the old values (a sensitive one waits for a second admin again)
create or replace function public.admin_revert_edit(p_edit uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.admin_data_edits;
  row_now jsonb;
  c jsonb;
  patch jsonb := '{}'::jsonb;
begin
  if public.my_role() is distinct from 'admin' or not public.admin_stepped_up() then raise exception 'ยืนยันรหัสผ่านก่อนแก้ข้อมูล'; end if;
  select * into e from public.admin_data_edits where id = p_edit;
  if not found or e.status <> 'applied' then raise exception 'ย้อนได้เฉพาะการแก้ที่มีผลอยู่'; end if;
  row_now := public.admin_row(e.table_name, e.row_id);
  for c in select * from jsonb_array_elements(e.changes) loop
    if row_now is null or (row_now->(c->>'col')) is distinct from (c->'after') then raise exception 'ข้อมูลถูกแก้ต่อไปแล้ว ย้อนจากการแก้ล่าสุดแทน'; end if;
    patch := patch || jsonb_build_object(c->>'col', c->'before');
  end loop;
  return public.admin_edit(e.table_name, e.row_id, patch, p_reason, e.title, e.id);
end $$;

-- put back a change a trainer or gym made themselves
create or replace function public.admin_revert_self_edit(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.self_edits;
begin
  if not public.admin_stepped_up() then raise exception 'ยืนยันรหัสผ่านก่อนแก้ข้อมูล'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'ใส่เหตุผลอย่างน้อย 10 ตัวอักษร'; end if;
  select * into s from public.self_edits where id = p_id for update;
  if not found or s.reverted_at is not null then raise exception 'ไม่มีรายการนี้แล้ว'; end if;
  if s.target_type = 'coach' then
    execute format('update public.coach_profiles set %I = (select %I from jsonb_populate_record(null::public.coach_profiles, $1)) where trainer_id = $2', s.field, s.field)
      using jsonb_build_object(s.field, s.before), s.target_id;
    if s.field in ('headline', 'about', 'specialties') then
      execute format('update public.onsite_profiles set %I = (select %I from jsonb_populate_record(null::public.onsite_profiles, $1)) where trainer_id = $2', s.field, s.field)
        using jsonb_build_object(s.field, s.before), s.target_id;
    end if;
  else
    execute format('update public.gyms set %I = (select %I from jsonb_populate_record(null::public.gyms, $1)) where id = $2', s.field, s.field)
      using jsonb_build_object(s.field, s.before), s.target_id;
  end if;
  update public.self_edits set reverted_at = now(), reverted_by = (select auth.uid()), revert_reason = trim(p_reason) where id = p_id;
  insert into public.admin_audit (admin_id, action, target_type, target_id, detail)
  values ((select auth.uid()), 'self_edit_revert', s.target_type, s.target_id::text, jsonb_build_object('field', s.field, 'reason', trim(p_reason)));
end $$;

revoke execute on function public.admin_stepped_up() from public, anon;
revoke execute on function public.admin_edit(text, uuid, jsonb, text, text, uuid) from public, anon;
revoke execute on function public.admin_decide_edit(uuid, boolean) from public, anon;
revoke execute on function public.admin_withdraw_edit(uuid) from public, anon;
revoke execute on function public.admin_revert_edit(uuid, text) from public, anon;
revoke execute on function public.admin_revert_self_edit(uuid, text) from public, anon;
grant execute on function public.admin_stepped_up() to authenticated;
grant execute on function public.admin_edit(text, uuid, jsonb, text, text, uuid) to authenticated;
grant execute on function public.admin_decide_edit(uuid, boolean) to authenticated;
grant execute on function public.admin_withdraw_edit(uuid) to authenticated;
grant execute on function public.admin_revert_edit(uuid, text) to authenticated;
grant execute on function public.admin_revert_self_edit(uuid, text) to authenticated;
