-- =====================================================================
-- Launch readiness + PDPA
--  1) consents       who accepted which document version, and when
--                    (terms + privacy notice [+ trainer agreement] at sign-up, health consent + health
--                    disclaimer at the intake, refund policy at checkout); the health consent can be withdrawn
--  2) data_requests  data-subject requests (download, delete, correct, object) — answered within 30 days
--  3) data_breaches  incident log with the 72-hour deadline to notify the PDPC (สคส.)
--  4) receipts       gapless yearly receipt numbers on successful payments (RC2569-000001)
--  5) email_log      each reminder / receipt email is sent once
--  6) daily_maintenance()  packages whose period has ended → 'expired', checkouts never paid → 'canceled'
--                    runs from pg_cron at 00:05 Bangkok when the extension is available, and from the Vercel cron
--  "paid" now means status in ('active', 'expired'): expired = paid, and the period is over
-- รันต่อจาก 20261111000000_approval_terms_hardening.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) CONSENTS
-- ---------------------------------------------------------------------
create table public.consents (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('terms', 'privacy', 'trainer', 'health', 'disclaimer', 'refund')),
  version      text not null check (version ~ '^[0-9A-Za-z.\-]{1,20}$'),
  accepted_at  timestamptz not null default now(),
  withdrawn_at timestamptz,
  source       text not null default 'app' check (length(source) <= 40),
  user_agent   text check (length(user_agent) <= 300)
);
create index consents_user_idx on public.consents (user_id, kind, accepted_at desc);
alter table public.consents enable row level security;
create policy "consents: read own" on public.consents for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.consents from anon, authenticated;
grant select on public.consents to authenticated;
grant select, insert, update on public.consents to service_role;

-- the documents the account has accepted, e.g. 'terms@1.0,privacy@1.0' — compared with the current versions in the app
-- written only by handle_new_user() and record_consents(); users cannot set it themselves
alter table public.profiles add column legal_accepted text check (length(legal_accepted) <= 200);
grant select (id, role, full_name, avatar_url, phone, invite_code, created_at, updated_at, approved_at, suspended_at, erased_at, legal_accepted)
  on public.profiles to authenticated;

-- 'terms@1.0,privacy@1.0' → rows; anything that is not a known document@version is dropped
create or replace function public.consent_items(p text)
returns table (ord bigint, kind text, version text) language sql immutable set search_path = '' as $$
  select x.ord, split_part(x.item, '@', 1), split_part(x.item, '@', 2)
  from unnest(string_to_array(coalesce(p, ''), ',')) with ordinality as x (item, ord)
  where x.item ~ '^(terms|privacy|trainer|health|disclaimer|refund)@[0-9A-Za-z.\-]{1,20}$'
$$;

-- the signed-in user accepts documents; accepting terms / privacy / trainer agreement also updates legal_accepted
create or replace function public.record_consents(p_items text, p_source text default 'app', p_user_agent text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := auth.uid();
  v_norm text;
  v_n    int;
begin
  if v_me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  select string_agg(kind || '@' || version, ',' order by ord) into v_norm from public.consent_items(p_items);
  if v_norm is null then raise exception 'ไม่พบเอกสารที่ยอมรับ'; end if;
  insert into public.consents (user_id, kind, version, source, user_agent)
  select v_me, kind, version, left(coalesce(nullif(trim(p_source), ''), 'app'), 40), left(p_user_agent, 300)
  from public.consent_items(p_items) order by ord;
  get diagnostics v_n = row_count;
  if exists (select 1 from public.consent_items(p_items) where kind in ('terms', 'privacy', 'trainer')) then
    update public.profiles set legal_accepted = left(
      (select string_agg(kind || '@' || version, ',' order by ord) from public.consent_items(p_items) where kind in ('terms', 'privacy', 'trainer')), 200)
    where id = v_me;
  end if;
  return v_n;
end $$;

-- withdrawing the health consent deletes the health data it covered: the intake (PAR-Q+, conditions, medicines,
-- injuries, doctor's files list) and the athlete health records (labs, blood pressure, prescriptions and their notes).
-- the files themselves are removed by the server action before this runs
create or replace function public.withdraw_health_consent()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not exists (select 1 from public.profiles where id = v_me and role::text = 'client') then
    raise exception 'ใช้ได้เฉพาะบัญชีลูกค้า';
  end if;
  delete from public.client_intakes where client_id = v_me;
  delete from public.lab_results where client_id = v_me;
  delete from public.bp_logs where client_id = v_me;
  delete from public.med_entries where client_id = v_me;   -- notes on them go too
  update public.consents set withdrawn_at = now()
  where user_id = v_me and kind = 'health' and withdrawn_at is null;
end $$;

-- sign-up: the documents ticked on the form arrive in the user metadata ('legal', 'ua') and are recorded with the account
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role    public.user_role;
  v_code    text;
  v_trainer uuid;
  v_legal   text;
begin
  -- sign-up can only create trainers or clients; anything else (including 'admin') becomes a client
  v_role := case when new.raw_user_meta_data ->> 'role' = 'trainer'
                 then 'trainer'::public.user_role else 'client'::public.user_role end;
  select string_agg(kind || '@' || version, ',' order by ord) into v_legal
  from public.consent_items(new.raw_user_meta_data ->> 'legal') where kind in ('terms', 'privacy', 'trainer');

  insert into public.profiles (id, role, full_name, invite_code, approved_at, legal_accepted)
  values (
    new.id,
    v_role,
    left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80),
    case when v_role = 'trainer' then public.generate_invite_code() end,
    case when v_role = 'trainer' then null else now() end,
    left(v_legal, 200)
  );

  if v_legal is not null then
    insert into public.consents (user_id, kind, version, source, user_agent)
    select new.id, kind, version, 'signup', left(new.raw_user_meta_data ->> 'ua', 300)
    from public.consent_items(v_legal) order by ord;
  end if;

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

-- ---------------------------------------------------------------------
-- 2) DATA-SUBJECT REQUESTS (PDPA: answer within 30 days)
--    download is self-serve and logged as done; delete / correct / object wait for the admin
-- ---------------------------------------------------------------------
create table public.data_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('export', 'delete', 'correct', 'object', 'other')),
  status      text not null default 'open' check (status in ('open', 'done', 'rejected', 'canceled')),
  details     text check (length(details) <= 1000),
  created_at  timestamptz not null default now(),
  due_at      timestamptz not null default now() + interval '30 days',
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution  text check (length(resolution) <= 1000)
);
create index data_requests_open_idx on public.data_requests (due_at) where status = 'open';
create index data_requests_user_idx on public.data_requests (user_id, created_at desc);
create unique index data_requests_one_open on public.data_requests (user_id, kind) where status = 'open';
alter table public.data_requests enable row level security;
create policy "data_requests: read own" on public.data_requests for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.data_requests from anon, authenticated;
grant select on public.data_requests to authenticated;
grant select, insert, update on public.data_requests to service_role;

create or replace function public.request_data_action(p_kind text, p_details text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then raise exception 'ต้องเข้าสู่ระบบก่อน'; end if;
  if p_kind not in ('export', 'delete', 'correct', 'object', 'other') then raise exception 'ประเภทคำขอไม่ถูกต้อง'; end if;
  if p_kind = 'export' then
    -- the download happens at once; the row is the record that it was given
    insert into public.data_requests (user_id, kind, status, resolved_at, resolution)
    values (v_me, 'export', 'done', now(), 'ดาวน์โหลดเองจากหน้าบัญชี')
    returning id into v_id;
    return v_id;
  end if;
  if exists (select 1 from public.data_requests where user_id = v_me and kind = p_kind and status = 'open') then
    raise exception 'ส่งคำขอนี้ไปแล้ว ผู้ดูแลจะตอบภายใน 30 วัน';
  end if;
  insert into public.data_requests (user_id, kind, details)
  values (v_me, p_kind, nullif(left(trim(coalesce(p_details, '')), 1000), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.cancel_data_request(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.data_requests set status = 'canceled', resolved_at = now(), resolution = 'ผู้ใช้ยกเลิกคำขอเอง'
  where id = p_id and user_id = auth.uid() and status = 'open';
  if not found then raise exception 'ไม่พบคำขอที่ยกเลิกได้'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) DATA BREACHES (server only): notify the PDPC within 72 hours of learning of it unless there is no risk,
--    and tell the people affected without delay when the risk is high
-- ---------------------------------------------------------------------
create table public.data_breaches (
  id                uuid primary key default gen_random_uuid(),
  detected_at       timestamptz not null,
  summary           text not null check (length(trim(summary)) between 5 and 2000),
  data_kinds        text check (length(data_kinds) <= 500),
  affected_count    int check (affected_count >= 0),
  risk              text not null check (risk in ('none', 'risk', 'high')),
  pdpc_notified_at  timestamptz,
  users_notified_at timestamptz,
  actions           text check (length(actions) <= 2000),
  closed_at         timestamptz,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now()
);
alter table public.data_breaches enable row level security;   -- no policies: server only
revoke all on public.data_breaches from anon, authenticated;
grant select, insert, update on public.data_breaches to service_role;

-- ---------------------------------------------------------------------
-- 4) RECEIPTS: a gapless number per Buddhist-era year, given when the payment succeeds
-- ---------------------------------------------------------------------
alter table public.payments
  add column receipt_no   text unique,
  add column receipt_name text;   -- the payer's name when the receipt was issued (kept for tax records)
create table public.receipt_counters (year int primary key, last int not null default 0);
alter table public.receipt_counters enable row level security;
revoke all on public.receipt_counters from anon, authenticated;

create or replace function public.next_receipt_no(p_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_year int := extract(year from (coalesce(p_at, now()) at time zone 'Asia/Bangkok'))::int + 543;
  v_n    int;
begin
  -- the row lock on the year's counter keeps numbers gapless and unique under concurrent payments
  insert into public.receipt_counters (year, last) values (v_year, 1)
  on conflict (year) do update set last = public.receipt_counters.last + 1
  returning last into v_n;
  return 'RC' || v_year::text || '-' || lpad(v_n::text, 6, '0');
end $$;
revoke execute on function public.next_receipt_no(timestamptz) from public, anon, authenticated;

create or replace function public.payments_receipt_no()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'succeeded' and new.receipt_no is null
     and (tg_op = 'INSERT' or old.status is distinct from 'succeeded') then
    new.receipt_no := public.next_receipt_no(coalesce(new.paid_at, now()));
    new.receipt_name := (select full_name from public.profiles where id = new.client_id);
  end if;
  return new;
end $$;
create trigger payments_receipt_no before insert or update of status on public.payments
  for each row execute function public.payments_receipt_no();

-- payments that succeeded before this migration get numbers in the order they were paid
do $$
declare
  r record;
begin
  for r in select id, paid_at, created_at, client_id from public.payments
           where status = 'succeeded' and receipt_no is null order by coalesce(paid_at, created_at), id loop
    update public.payments
      set receipt_no = public.next_receipt_no(coalesce(r.paid_at, r.created_at)),
          receipt_name = (select full_name from public.profiles where id = r.client_id)
      where id = r.id;
  end loop;
end $$;

revoke select on public.payments from anon, authenticated;
grant select (id, subscription_id, client_id, amount_satang, currency, provider, status, paid_at, created_at, trainer_id, receipt_no, receipt_name)
  on public.payments to authenticated;

-- ---------------------------------------------------------------------
-- 5) EMAIL LOG: the key (e.g. 'expiry7:<subscription id>', 'receipt:<payment id>') makes each email go out once
-- ---------------------------------------------------------------------
create table public.email_log (
  key     text primary key check (length(key) between 3 and 120),
  user_id uuid references public.profiles (id) on delete cascade,
  status  text not null default 'sending' check (status in ('sending', 'sent', 'skipped', 'failed')),
  detail  text check (length(detail) <= 300),
  sent_at timestamptz not null default now()
);
alter table public.email_log enable row level security;   -- no policies: server only
revoke all on public.email_log from anon, authenticated;
grant select, insert, update, delete on public.email_log to service_role;

-- clients whose paid time ends within p_days (latest end across their packages, so a queued renewal counts)
create or replace function public.expiring_memberships(p_days int)
returns table (client_id uuid, subscription_id uuid, period_end timestamptz, package_name text, full_name text, email text)
language sql stable security definer set search_path = '' as $$
  with until as (
    select s.client_id, max(s.current_period_end) as period_end
    from public.subscriptions s
    where s.status = 'active' and s.current_period_end > now()
    group by s.client_id
  )
  select distinct on (u.client_id) u.client_id, s.id, u.period_end, k.name, p.full_name, au.email::text
  from until u
  join public.subscriptions s on s.client_id = u.client_id and s.status = 'active' and s.current_period_end = u.period_end
  join public.packages k on k.id = s.package_id
  join public.profiles p on p.id = u.client_id and p.suspended_at is null and p.erased_at is null
  join auth.users au on au.id = u.client_id
  where u.period_end <= now() + make_interval(days => greatest(least(coalesce(p_days, 7), 60), 0))
  order by u.client_id, s.current_period_start desc
$$;
revoke execute on function public.expiring_memberships(int) from public, anon, authenticated;
grant execute on function public.expiring_memberships(int) to service_role;

-- ---------------------------------------------------------------------
-- 6) DAILY MAINTENANCE
-- ---------------------------------------------------------------------
create or replace function public.daily_maintenance()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_expired   int;
  v_abandoned int;
begin
  -- access already follows the dates; this keeps the status honest for the back office and reports
  update public.subscriptions set status = 'expired'
  where status = 'active' and current_period_end is not null and current_period_end <= now();
  get diagnostics v_expired = row_count;
  -- a checkout never paid in 30 days is dropped (a very late payment still activates it: payments match by id)
  update public.subscriptions set status = 'canceled', canceled_at = now()
  where status = 'pending' and created_at < now() - interval '30 days';
  get diagnostics v_abandoned = row_count;
  return jsonb_build_object('expired', v_expired, 'abandoned', v_abandoned, 'ran_at', now());
end $$;
revoke execute on function public.daily_maintenance() from public, anon, authenticated;
grant execute on function public.daily_maintenance() to service_role;

-- pg_cron on Supabase: Dashboard → Database → Extensions → pg_cron. Scheduled here when it can be;
-- otherwise the Vercel cron (/api/cron/daily) does the same work every morning
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron with schema pg_catalog;
      perform cron.schedule('fitpao-daily-maintenance', '5 17 * * *', 'select public.daily_maintenance()');  -- 17:05 UTC = 00:05 Bangkok
    exception when others then
      raise notice 'pg_cron not scheduled (%): the Vercel cron /api/cron/daily still runs daily_maintenance()', sqlerrm;
    end;
  end if;
end $do$;

-- a coach can still invite a client whose package has just ended to renew
create or replace function public.nudge_renewal(p_client uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_last timestamptz;
begin
  if not public.is_trainer_of(p_client) then
    raise exception 'ไม่ใช่ลูกค้าของคุณ';
  end if;
  select max(renewal_nudged_at) into v_last from public.subscriptions where client_id = p_client;
  if v_last is not null and v_last > now() - interval '20 hours' then
    raise exception 'ชวนต่ออายุไปแล้ววันนี้';
  end if;
  update public.subscriptions set renewal_nudged_at = now()
  where client_id = p_client and status in ('active', 'expired')
    and current_period_end = (select max(current_period_end) from public.subscriptions where client_id = p_client and status in ('active', 'expired'));
  return now();
end $$;

-- ---------------------------------------------------------------------
-- 7) ERASURE CLOSES THE DELETE REQUEST; THE OVERVIEW COUNTS OPEN REQUESTS AND BREACHES
-- ---------------------------------------------------------------------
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
  delete from public.email_log where user_id = p_user;
  update public.coaching_relationships set status = 'ended' where (client_id = p_user or trainer_id = p_user) and status = 'active';
  update public.data_requests set status = 'done', resolved_at = now(), resolution = 'ลบข้อมูลแล้ว เก็บไว้เฉพาะประวัติการชำระเงินตามกฎหมายภาษี'
    where user_id = p_user and status = 'open' and kind = 'delete';
  update public.profiles
    set full_name = 'ผู้ใช้ที่ลบข้อมูลแล้ว', phone = null, avatar_url = null, invite_code = null,
        suspended_at = coalesce(suspended_at, now()), suspended_reason = 'ลบข้อมูลตามคำขอ (PDPA)', erased_at = now()
    where id = p_user;
end $$;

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
    'pending_payments_24h', (select count(*) from public.payments where status = 'pending' and created_at >= now() - interval '1 day'),
    'data_requests_open', (select count(*) from public.data_requests where status = 'open'),
    'data_requests_due_7d', (select count(*) from public.data_requests where status = 'open' and due_at <= now() + interval '7 days'),
    'breaches_open', (select count(*) from public.data_breaches where closed_at is null)
  );
$$;

revoke execute on function public.admin_erase_user(uuid) from public, anon, authenticated;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_erase_user(uuid) to service_role;
grant execute on function public.admin_overview() to service_role;
revoke execute on function public.payments_receipt_no() from public, anon, authenticated;
revoke execute on function public.record_consents(text, text, text) from public, anon;
revoke execute on function public.withdraw_health_consent() from public, anon;
revoke execute on function public.request_data_action(text, text) from public, anon;
revoke execute on function public.cancel_data_request(uuid) from public, anon;
grant execute on function public.record_consents(text, text, text) to authenticated;
grant execute on function public.withdraw_health_consent() to authenticated;
grant execute on function public.request_data_action(text, text) to authenticated;
grant execute on function public.cancel_data_request(uuid) to authenticated;
