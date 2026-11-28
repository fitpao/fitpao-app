-- =====================================================================
-- Phase 2–3, step 3 additions + step 4
--   เทรนนอกยิม (mobile)  the trainer also trains at the client's place (home, condo gym, office) within a radius of
--                        a base point, for a travel fee per session (no platform fee on travel). Hours "นอกยิม" are
--                        trainer_slots rows without a gym; offers, packs and sessions without a gym are mobile.
--   notifications        what happened with a booking (booked, canceled, reminders, absences, disputes), shown in
--                        the app and emailed (email_log keeps each email to once)
--   reminders            onsite_sessions.reminded_at: the daily job emails tomorrow's sessions once
--   หาเทรนเนอร์ (find)    no new tables: listed + verified trainers, read by the server
-- Run after 20261118000000_onsite.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- mobile trainers
alter table public.onsite_profiles
  add column if not exists mobile_on         boolean not null default false,
  add column if not exists mobile_area       text check (length(mobile_area) <= 120),
  add column if not exists mobile_lat        double precision check (mobile_lat between -90 and 90),
  add column if not exists mobile_lng        double precision check (mobile_lng between -180 and 180),
  add column if not exists mobile_radius_km  int check (mobile_radius_km between 1 and 30),
  add column if not exists mobile_fee_satang int check (mobile_fee_satang between 0 and 1000000);
alter table public.onsite_profiles drop constraint if exists onsite_profiles_mobile_check;
alter table public.onsite_profiles add constraint onsite_profiles_mobile_check
  check (not mobile_on or (mobile_lat is not null and mobile_lng is not null and mobile_radius_km is not null and mobile_fee_satang is not null));
grant select (mobile_on, mobile_area, mobile_lat, mobile_lng, mobile_radius_km, mobile_fee_satang) on public.onsite_profiles to authenticated;

-- hours without a gym = hours for training at clients' places
alter table public.trainer_slots alter column gym_id drop not null;

alter table public.session_offers alter column gym_id drop not null;
alter table public.session_offers add column if not exists mode text not null default 'gym';
alter table public.session_offers drop constraint if exists session_offers_mode_check;
alter table public.session_offers add constraint session_offers_mode_check check (mode in ('gym', 'mobile') and ((mode = 'gym') = (gym_id is not null)));

alter table public.session_packs alter column gym_id drop not null;
alter table public.session_packs
  add column if not exists mode              text not null default 'gym',
  add column if not exists travel_fee_satang int not null default 0,
  add column if not exists place_label       text check (length(trim(place_label)) between 2 and 80),
  add column if not exists place_address     text check (length(trim(place_address)) between 5 and 300),
  add column if not exists place_lat         double precision check (place_lat between -90 and 90),
  add column if not exists place_lng         double precision check (place_lng between -180 and 180);
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.session_packs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%total_satang = %' loop
    execute format('alter table public.session_packs drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.session_packs add constraint session_packs_total_check
  check (total_satang = price_satang + (venue_fee_satang + travel_fee_satang) * sessions);
alter table public.session_packs drop constraint if exists session_packs_mode_check;
alter table public.session_packs add constraint session_packs_mode_check check (
  mode in ('gym', 'mobile') and travel_fee_satang between 0 and 1000000
  and (mode = 'gym') = (gym_id is not null)
  and (mode = 'gym' or (place_address is not null and place_lat is not null and place_lng is not null and venue_fee_satang = 0))
  and (mode = 'mobile' or travel_fee_satang = 0)
);
-- the client's address goes to the client and (once paid) the trainer only
grant select (mode, travel_fee_satang, place_label, place_address) on public.session_packs to authenticated;

alter table public.onsite_sessions alter column gym_id drop not null;
alter table public.onsite_sessions add column if not exists reminded_at timestamptz;

-- the trainer's wallet: travel fees count in full (no platform fee), less refunded sessions
create or replace function public.trainer_balance(p_trainer uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select p.amount_satang - round(p.amount_satang * coalesce(p.fee_pct, 20) / 100.0)::bigint as net,
           p.paid_at + make_interval(days => coalesce(p.hold_days, 7)) <= now() as cleared
    from public.payments p
    where p.trainer_id = p_trainer and p.status = 'succeeded' and p.paid_at is not null
    union all
    select x.part - round(x.part * x.fee_pct / 100.0)::bigint + x.travel,
           x.paid_at + make_interval(days => x.hold_days) <= now()
    from (
      select k.price_satang - round(k.price_satang * k.refunded_sessions / k.sessions::numeric)::bigint as part,
             (k.travel_fee_satang * (k.sessions - k.refunded_sessions))::bigint as travel, k.fee_pct, k.hold_days, k.paid_at
      from public.session_packs k where k.trainer_id = p_trainer and k.status = 'paid'
    ) x
  ), o as (
    select status, amount_satang from public.payouts where trainer_id = p_trainer and status <> 'failed'
  )
  select
    greatest(0, coalesce((select sum(net) from e where cleared), 0) - coalesce((select sum(amount_satang) from o), 0))::bigint,
    coalesce((select sum(net) from e where not cleared), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'processing'), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'paid'), 0)::bigint;
$$;
revoke execute on function public.trainer_balance(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- notifications
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (length(kind) between 2 and 40),
  title      text not null check (length(title) between 1 and 120),
  body       text check (length(body) <= 500),
  link       text check (length(link) <= 300 and link ~ '^/'),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notifications: read own" on public.notifications;
create policy "notifications: read own" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "notifications: mark own read" on public.notifications;
create policy "notifications: mark own read" on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.notifications to service_role;
grant usage, select on all sequences in schema public to service_role;
