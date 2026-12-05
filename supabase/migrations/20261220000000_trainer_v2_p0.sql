-- ============================================================================================================
-- 20261220000000_trainer_v2_p0.sql (README 6.68): Trainer Membership V2, P0 foundations, behind the switch trainer_v2
-- (off, and locked in the app until Product + Finance approve the policy). PROPOSAL ONLY: no price here is approved.
--
--   trainer_saas_plan_versions   FREE / COACH / PRO: price, term prices, roster and connected limits, storage target
--                                (seeded as status 'draft' from POLICY-DRAFT.json; nothing sells while draft)
--   trainer_saas_subscriptions   the trainer's plan (manual renewal; one running per trainer)
--   trainer_saas_invoices        what the trainer pays for it (paid by transfer like other purchases; never in the wallet)
--   fee_policy_versions          Hybrid commission in bps: BYO 0 / marketplace trial 1000 / first full 1000 / repeat 500
--   trainer_client_origins       where a trainer–client pair came from: byo / marketplace / legacy / review (+ events)
--   trainer_client_seats         roster and connected seats, with 7-day reservations, counted under a lock
--   order_quotes                 the classification and fee frozen before a client pays (the webhook never recalculates)
--   fee_ledger                   fee and reversal entries per order (append only)
--   can_coach_online(client)     client_paid(client) OR (switch on AND an active connected seat with that coach);
--                                with the switch off it is exactly client_paid (programs, meals, form checks behave as before)
--
-- Additive: new tables and functions; the four policies that used client_paid now use can_coach_online (same result
-- while the switch is off); transfer_slips gains the kind 'saas'. No money moves, no old row is changed or backfilled:
-- pairs without an origin are classified when a quote is asked for (prior paid history → legacy, else review).
-- Run after 20261219000000_trainer_paperwork.sql. Safe to run twice.
-- ============================================================================================================

-- ------------------------------------------------------------------ the switch (off)
alter table public.feature_switches drop constraint if exists feature_switches_key_check;
alter table public.feature_switches add constraint feature_switches_key_check
  check (key in ('athlete', 'client_tour', 'coach_tour', 'onsite', 'find', 'gyms', 'quests', 'ads',
                 'wellness_physio', 'wellness_diet', 'wellness_massage', 'wellness_yoga', 'home_groups', 'trainer_v2'));
insert into public.feature_switches (key, enabled) values ('trainer_v2', false) on conflict (key) do nothing;

-- ------------------------------------------------------------------ plans
create table if not exists public.trainer_saas_plan_versions (
  id               uuid primary key default gen_random_uuid(),
  plan_key         text not null check (plan_key in ('free', 'coach', 'pro')),
  version          integer not null check (version > 0),
  monthly_satang   bigint not null check (monthly_satang >= 0),
  annual_satang    bigint not null check (annual_satang >= 0),
  roster_limit     integer check (roster_limit is null or roster_limit >= 0),      -- null = no package limit (fair use applies)
  connected_limit  integer not null check (connected_limit >= 0),
  storage_mb       integer not null check (storage_mb >= 0),                         -- a target; not enforced until approved
  status           text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  effective_from   date,
  approved_by      uuid references public.profiles (id) on delete set null,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (plan_key, version),
  check ((status = 'approved') = (approved_at is not null) or status = 'retired'),
  check (plan_key <> 'free' or (monthly_satang = 0 and annual_satang = 0))
);
insert into public.trainer_saas_plan_versions (plan_key, version, monthly_satang, annual_satang, roster_limit, connected_limit, storage_mb) values
  ('free', 1, 0, 0, 20, 5, 500),
  ('coach', 1, 19900, 199000, null, 20, 5120),
  ('pro', 1, 39900, 399000, null, 50, 15360)
on conflict (plan_key, version) do nothing;
alter table public.trainer_saas_plan_versions enable row level security;
drop policy if exists "plan versions: trainers and admins read" on public.trainer_saas_plan_versions;
create policy "plan versions: trainers and admins read" on public.trainer_saas_plan_versions for select to authenticated
  using (public.my_role() in ('trainer', 'admin'));
revoke all on public.trainer_saas_plan_versions from anon, authenticated;
grant select on public.trainer_saas_plan_versions to authenticated;

create table if not exists public.trainer_saas_subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  trainer_id           uuid not null references public.profiles (id) on delete cascade,
  plan_version_id      uuid not null references public.trainer_saas_plan_versions (id),
  term                 text not null check (term in ('month', 'year')),
  status               text not null default 'pending' check (status in ('pending', 'active', 'expired', 'canceled')),
  current_period_start timestamptz,
  current_period_end   timestamptz,
  cancel_at_period_end boolean not null default false,
  founding             boolean not null default false,
  created_at           timestamptz not null default now(),
  check (status <> 'active' or (current_period_start is not null and current_period_end > current_period_start))
);
create unique index if not exists trainer_saas_one_running on public.trainer_saas_subscriptions (trainer_id) where status in ('pending', 'active');
alter table public.trainer_saas_subscriptions enable row level security;
drop policy if exists "saas subs: own or admin" on public.trainer_saas_subscriptions;
create policy "saas subs: own or admin" on public.trainer_saas_subscriptions for select to authenticated
  using (trainer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.trainer_saas_subscriptions from anon, authenticated;
grant select on public.trainer_saas_subscriptions to authenticated;

create table if not exists public.trainer_saas_invoices (
  id              uuid primary key default gen_random_uuid(),
  trainer_id      uuid not null references public.profiles (id) on delete cascade,
  subscription_id uuid not null references public.trainer_saas_subscriptions (id) on delete cascade,
  plan_version_id uuid not null references public.trainer_saas_plan_versions (id),
  term            text not null check (term in ('month', 'year')),
  amount_satang   bigint not null check (amount_satang > 0),
  provider        text not null default 'transfer' check (provider in ('transfer', 'mock')),
  provider_ref    text unique,
  status          text not null default 'pending' check (status in ('pending', 'paid', 'canceled', 'refunded')),
  period_start    timestamptz,
  period_end      timestamptz,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  check ((status in ('paid', 'refunded')) = (paid_at is not null))
);
create index if not exists trainer_saas_invoices_trainer on public.trainer_saas_invoices (trainer_id, created_at desc);
alter table public.trainer_saas_invoices enable row level security;
drop policy if exists "saas invoices: own or admin" on public.trainer_saas_invoices;
create policy "saas invoices: own or admin" on public.trainer_saas_invoices for select to authenticated
  using (trainer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.trainer_saas_invoices from anon, authenticated;
grant select on public.trainer_saas_invoices to authenticated;

-- paying for a plan by transfer: the slip's kind
alter table public.transfer_slips drop constraint if exists transfer_slips_kind_check;
alter table public.transfer_slips add constraint transfer_slips_kind_check check (kind in ('payment', 'gym_order', 'session_pack', 'ad', 'saas'));

-- ------------------------------------------------------------------ commission policy (Hybrid)
create table if not exists public.fee_policy_versions (
  id               uuid primary key default gen_random_uuid(),
  version          integer not null unique check (version > 0),
  byo_bps          integer not null check (byo_bps between 0 and 10000),
  trial_bps        integer not null check (trial_bps between 0 and 10000),
  first_bps        integer not null check (first_bps between 0 and 10000),
  repeat_bps       integer not null check (repeat_bps between 0 and 10000),
  attribution_days integer not null check (attribution_days between 1 and 365),
  reserve_days     integer not null check (reserve_days between 1 and 30),
  grace_days       integer not null check (grace_days between 0 and 30),
  status           text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approved_by      uuid references public.profiles (id) on delete set null,
  approved_at      timestamptz,
  created_at       timestamptz not null default now()
);
insert into public.fee_policy_versions (version, byo_bps, trial_bps, first_bps, repeat_bps, attribution_days, reserve_days, grace_days)
values (1, 0, 1000, 1000, 500, 90, 7, 7) on conflict (version) do nothing;
alter table public.fee_policy_versions enable row level security;
drop policy if exists "fee policy: trainers and admins read" on public.fee_policy_versions;
create policy "fee policy: trainers and admins read" on public.fee_policy_versions for select to authenticated using (public.my_role() in ('trainer', 'admin'));
revoke all on public.fee_policy_versions from anon, authenticated;
grant select on public.fee_policy_versions to authenticated;

-- ------------------------------------------------------------------ origins and seats
create table if not exists public.trainer_client_origins (
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  client_id   uuid not null references public.profiles (id) on delete cascade,
  origin      text not null check (origin in ('byo', 'marketplace', 'legacy', 'review')),
  evidence    jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  decided_by  uuid references public.profiles (id) on delete set null,   -- an admin, for review/dispute; null = the server's rule
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (trainer_id, client_id)
);
create table if not exists public.trainer_client_origin_events (
  id         bigint generated always as identity primary key,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('invite', 'lead', 'booking', 'purchase', 'set', 'dispute', 'admin_set')),
  origin     text check (origin in ('byo', 'marketplace', 'legacy', 'review')),
  detail     jsonb not null default '{}'::jsonb,
  actor      uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists origin_events_pair on public.trainer_client_origin_events (trainer_id, client_id, created_at);
alter table public.trainer_client_origins enable row level security;
alter table public.trainer_client_origin_events enable row level security;
drop policy if exists "origins: trainer or admin reads" on public.trainer_client_origins;
create policy "origins: trainer or admin reads" on public.trainer_client_origins for select to authenticated using (trainer_id = (select auth.uid()) or public.my_role() = 'admin');
drop policy if exists "origin events: admin reads" on public.trainer_client_origin_events;
create policy "origin events: admin reads" on public.trainer_client_origin_events for select to authenticated using (public.my_role() = 'admin');
revoke all on public.trainer_client_origins, public.trainer_client_origin_events from anon, authenticated;
grant select on public.trainer_client_origins, public.trainer_client_origin_events to authenticated;

create table if not exists public.trainer_client_seats (
  id             uuid primary key default gen_random_uuid(),
  trainer_id     uuid not null references public.profiles (id) on delete cascade,
  client_id      uuid not null references public.profiles (id) on delete cascade,
  kind           text not null check (kind in ('roster', 'connected')),
  status         text not null default 'active' check (status in ('reserved', 'active', 'archived')),
  reserved_until timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (trainer_id, client_id, kind),
  check (status <> 'reserved' or reserved_until is not null)
);
create index if not exists seats_trainer on public.trainer_client_seats (trainer_id, kind, status);
create index if not exists seats_client on public.trainer_client_seats (client_id) where status = 'active';
alter table public.trainer_client_seats enable row level security;
drop policy if exists "seats: trainer, client or admin reads" on public.trainer_client_seats;
create policy "seats: trainer, client or admin reads" on public.trainer_client_seats for select to authenticated
  using (trainer_id = (select auth.uid()) or client_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.trainer_client_seats from anon, authenticated;
grant select on public.trainer_client_seats to authenticated;

-- ------------------------------------------------------------------ quotes and the fee ledger
create table if not exists public.order_quotes (
  id                uuid primary key default gen_random_uuid(),
  trainer_id        uuid not null references public.profiles (id) on delete cascade,
  client_id         uuid not null references public.profiles (id) on delete cascade,
  order_kind        text not null check (order_kind in ('payment', 'session_pack')),
  order_id          uuid,
  trial             boolean not null default false,
  classification    text not null check (classification in ('byo', 'marketplace_trial', 'marketplace_first', 'marketplace_repeat', 'legacy', 'review')),
  fee_base_satang   bigint not null check (fee_base_satang >= 0),
  fee_bps           integer check (fee_bps between 0 and 10000),             -- null for legacy (the existing snapshot applies) and review
  fee_satang        bigint check (fee_satang >= 0),
  policy_version_id uuid not null references public.fee_policy_versions (id),
  expires_at        timestamptz not null,
  used_at           timestamptz,
  created_at        timestamptz not null default now(),
  check ((fee_bps is null) = (fee_satang is null)),
  check (classification not in ('legacy', 'review') or fee_bps is null)
);
create unique index if not exists order_quotes_one_per_order on public.order_quotes (order_kind, order_id) where order_id is not null;
create index if not exists order_quotes_pair on public.order_quotes (trainer_id, client_id, created_at desc);
alter table public.order_quotes enable row level security;
drop policy if exists "quotes: trainer or admin reads" on public.order_quotes;
create policy "quotes: trainer or admin reads" on public.order_quotes for select to authenticated using (trainer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.order_quotes from anon, authenticated;
grant select on public.order_quotes to authenticated;

create table if not exists public.fee_ledger (
  id            bigint generated always as identity primary key,
  quote_id      uuid not null references public.order_quotes (id) on delete restrict,
  trainer_id    uuid not null references public.profiles (id) on delete cascade,
  entry         text not null check (entry in ('fee', 'reversal')),
  amount_satang bigint not null,
  note          text check (length(note) <= 200),
  created_at    timestamptz not null default now(),
  check ((entry = 'fee' and amount_satang >= 0) or (entry = 'reversal' and amount_satang <= 0))
);
create unique index if not exists fee_ledger_one_fee on public.fee_ledger (quote_id) where entry = 'fee';
alter table public.fee_ledger enable row level security;
drop policy if exists "fee ledger: trainer or admin reads" on public.fee_ledger;
create policy "fee ledger: trainer or admin reads" on public.fee_ledger for select to authenticated using (trainer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.fee_ledger from anon, authenticated;
grant select on public.fee_ledger to authenticated;

-- ------------------------------------------------------------------ functions
-- the plan a trainer is on now: a running paid plan (or within the renewal grace), else the free plan
create or replace function public.trainer_plan(p_trainer uuid)
returns public.trainer_saas_plan_versions language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select v from public.trainer_saas_subscriptions s
       join public.trainer_saas_plan_versions v on v.id = s.plan_version_id
      where s.trainer_id = p_trainer and s.status in ('active', 'expired', 'canceled') and s.current_period_end is not null
        and s.current_period_end + make_interval(days => coalesce((select f.grace_days from public.fee_policy_versions f order by (f.status = 'approved') desc, f.version desc limit 1), 7)) > now()
        and s.current_period_start <= now()
      order by s.current_period_end desc limit 1),
    (select v from public.trainer_saas_plan_versions v where v.plan_key = 'free' and v.status <> 'retired' order by (v.status = 'approved') desc, v.version desc limit 1)
  );
$$;

-- what a trainer uses of their plan (one answer for every screen); the trainer themself, an admin or the server
create or replace function public.trainer_usage(p_trainer uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v public.trainer_saas_plan_versions;
  r_used integer; c_used integer; c_reserved integer; mkt integer;
begin
  -- the trainer, an admin, or the server (service key: no signed-in user; anon can't call this)
  if not (p_trainer = (select auth.uid()) or public.my_role() = 'admin' or (select auth.uid()) is null) then
    raise exception 'not allowed';
  end if;
  v := public.trainer_plan(p_trainer);
  select count(*) into r_used from public.trainer_client_seats s where s.trainer_id = p_trainer and s.kind = 'roster' and s.status = 'active';
  select count(*) filter (where s.status = 'active'), count(*) filter (where s.status = 'reserved' and s.reserved_until > now())
    into c_used, c_reserved from public.trainer_client_seats s where s.trainer_id = p_trainer and s.kind = 'connected';
  select count(*) into mkt from public.trainer_client_origins o where o.trainer_id = p_trainer and o.origin = 'marketplace';
  return jsonb_build_object('plan', v.plan_key, 'plan_version', v.version, 'plan_status', v.status,
    'roster', jsonb_build_object('used', r_used, 'limit', v.roster_limit),
    'connected', jsonb_build_object('used', c_used, 'reserved', c_reserved, 'limit', v.connected_limit),
    'marketplace', mkt, 'storage_mb', v.storage_mb);
end $$;

-- take a seat (roster: active now; connected: reserved for the policy's days until the client confirms), under a lock per
-- trainer and kind so two at once can't both take the last seat. Idempotent for a seat already held. Server only.
create or replace function public.take_seat(p_trainer uuid, p_client uuid, p_kind text)
returns public.trainer_client_seats language plpgsql security definer set search_path = '' as $$
declare
  v public.trainer_saas_plan_versions;
  lim integer; used integer; seat public.trainer_client_seats; days integer;
begin
  if p_kind not in ('roster', 'connected') then raise exception 'bad seat kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_trainer::text || ':' || p_kind, 0));
  select * into seat from public.trainer_client_seats where trainer_id = p_trainer and client_id = p_client and kind = p_kind for update;
  if found and (seat.status = 'active' or (seat.status = 'reserved' and seat.reserved_until > now())) then return seat; end if;
  -- a marketplace client in paid service doesn't use the trainer's BYO seats
  if exists (select 1 from public.trainer_client_origins o where o.trainer_id = p_trainer and o.client_id = p_client and o.origin = 'marketplace') then
    raise exception 'marketplace clients do not take BYO seats';
  end if;
  v := public.trainer_plan(p_trainer);
  lim := case when p_kind = 'roster' then v.roster_limit else v.connected_limit end;
  select count(*) into used from public.trainer_client_seats s
   where s.trainer_id = p_trainer and s.kind = p_kind and (s.status = 'active' or (s.status = 'reserved' and s.reserved_until > now()));
  if lim is not null and used >= lim then raise exception 'quota_full:%:%', p_kind, lim; end if;
  select f.reserve_days into days from public.fee_policy_versions f order by (f.status = 'approved') desc, f.version desc limit 1;
  insert into public.trainer_client_seats as s (trainer_id, client_id, kind, status, reserved_until)
  values (p_trainer, p_client, p_kind, case when p_kind = 'roster' then 'active' else 'reserved' end,
          case when p_kind = 'roster' then null else now() + make_interval(days => coalesce(days, 7)) end)
  on conflict (trainer_id, client_id, kind) do update set status = excluded.status, reserved_until = excluded.reserved_until, updated_at = now()
  returning * into seat;
  return seat;
end $$;

-- the client confirms the connection: a live reservation becomes an active connected seat
create or replace function public.confirm_seat(p_trainer uuid, p_client uuid)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update public.trainer_client_seats set status = 'active', reserved_until = null, updated_at = now()
     where trainer_id = p_trainer and client_id = p_client and kind = 'connected' and status = 'reserved' and reserved_until > now()
    returning 1)
  select exists (select 1 from u);
$$;

-- archive: history stays readable, nothing new is written; the seat is free again
create or replace function public.archive_seat(p_trainer uuid, p_client uuid, p_kind text)
returns void language sql security definer set search_path = '' as $$
  update public.trainer_client_seats set status = 'archived', reserved_until = null, updated_at = now()
   where trainer_id = p_trainer and client_id = p_client and kind = p_kind and status <> 'archived';
$$;

-- online coaching tools: paid as before, or (switch on) a connected seat with the client's active online coach
create or replace function public.can_coach_online(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.client_paid(p_client) or (
    public.feature_on('trainer_v2')
    and (p_client = (select auth.uid()) or public.is_trainer_of(p_client))
    and exists (
      select 1 from public.trainer_client_seats s
        join public.coaching_relationships r on r.trainer_id = s.trainer_id and r.client_id = s.client_id and r.status = 'active'
       where s.client_id = p_client and s.kind = 'connected' and s.status = 'active'
    )
  );
$$;

-- the quote before a client pays a trainer: classification and fee frozen here, under a lock per pair so two first purchases
-- at once can't both be "first". Legacy and review carry no V2 fee (legacy: the existing snapshot; review: an admin decides).
create or replace function public.make_quote(p_trainer uuid, p_client uuid, p_order_kind text, p_base_satang bigint, p_trial boolean default false)
returns public.order_quotes language plpgsql security definer set search_path = '' as $$
declare
  pol public.fee_policy_versions; o text; cls text; bps integer; q public.order_quotes;
begin
  if p_base_satang < 0 then raise exception 'bad base'; end if;
  select * into pol from public.fee_policy_versions where status = 'approved' order by version desc limit 1;
  if not found then raise exception 'policy_not_approved'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_trainer::text || ':' || p_client::text, 1));
  select origin into o from public.trainer_client_origins where trainer_id = p_trainer and client_id = p_client;
  if o is null then
    -- no V2 origin: paid together before → legacy (not backfilled: classified now, recorded as an event); otherwise review
    if exists (select 1 from public.payments p where p.client_id = p_client and p.trainer_id = p_trainer and p.status in ('succeeded', 'refunded'))
       or exists (select 1 from public.session_packs k where k.trainer_id = p_trainer and k.client_id = p_client and k.status = 'paid') then
      o := 'legacy';
    else
      o := 'review';
    end if;
    insert into public.trainer_client_origin_events (trainer_id, client_id, kind, origin, detail) values (p_trainer, p_client, 'set', o, jsonb_build_object('by', 'make_quote', 'stored', false));
  end if;
  if o = 'byo' then cls := 'byo'; bps := pol.byo_bps;
  elsif o = 'marketplace' then
    if p_trial then cls := 'marketplace_trial'; bps := pol.trial_bps;
    elsif exists (select 1 from public.order_quotes x where x.trainer_id = p_trainer and x.client_id = p_client and x.used_at is not null
                     and x.classification in ('marketplace_first', 'marketplace_repeat')) then cls := 'marketplace_repeat'; bps := pol.repeat_bps;
    else cls := 'marketplace_first'; bps := pol.first_bps;
    end if;
  else cls := o; bps := null;
  end if;
  insert into public.order_quotes (trainer_id, client_id, order_kind, trial, classification, fee_base_satang, fee_bps, fee_satang, policy_version_id, expires_at)
  values (p_trainer, p_client, p_order_kind, p_trial, cls, p_base_satang, bps,
          case when bps is null then null else (p_base_satang * bps + 5000) / 10000 end, pol.id, now() + interval '30 minutes')
  returning * into q;
  return q;
end $$;

-- the order was paid: tie the quote to it and book the fee once (idempotent). Expired quotes and other orders are refused.
create or replace function public.use_quote(p_quote uuid, p_order_id uuid)
returns public.order_quotes language plpgsql security definer set search_path = '' as $$
declare q public.order_quotes;
begin
  select * into q from public.order_quotes where id = p_quote for update;
  if not found then raise exception 'no quote'; end if;
  if q.used_at is not null then
    if q.order_id = p_order_id then return q; end if;
    raise exception 'quote used by another order';
  end if;
  if q.expires_at < now() then raise exception 'quote_expired'; end if;
  update public.order_quotes set order_id = p_order_id, used_at = now() where id = p_quote returning * into q;
  if q.fee_satang is not null then
    insert into public.fee_ledger (quote_id, trainer_id, entry, amount_satang) values (q.id, q.trainer_id, 'fee', q.fee_satang);
  end if;
  return q;
end $$;

-- a refund: a reversal entry from the same snapshot, never more than was booked
create or replace function public.reverse_fee(p_quote uuid, p_amount_satang bigint, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare booked bigint; reversed bigint; tid uuid;
begin
  if p_amount_satang <= 0 then raise exception 'bad amount'; end if;
  select trainer_id into tid from public.order_quotes where id = p_quote for update;
  select coalesce(sum(amount_satang) filter (where entry = 'fee'), 0), coalesce(-sum(amount_satang) filter (where entry = 'reversal'), 0)
    into booked, reversed from public.fee_ledger where quote_id = p_quote;
  if reversed + p_amount_satang > booked then raise exception 'reversal exceeds the fee booked'; end if;
  insert into public.fee_ledger (quote_id, trainer_id, entry, amount_satang, note) values (p_quote, tid, 'reversal', -p_amount_satang, p_note);
end $$;

-- a paid SaaS invoice turns the plan on: from the end of the running period if renewing early, else from now (idempotent)
create or replace function public.activate_saas_invoice(p_invoice uuid)
returns public.trainer_saas_invoices language plpgsql security definer set search_path = '' as $$
declare inv public.trainer_saas_invoices; sub public.trainer_saas_subscriptions; start_at timestamptz; end_at timestamptz;
begin
  select * into inv from public.trainer_saas_invoices where id = p_invoice for update;
  if not found then raise exception 'no invoice'; end if;
  if inv.status = 'paid' then return inv; end if;
  if inv.status <> 'pending' then raise exception 'invoice is %', inv.status; end if;
  select * into sub from public.trainer_saas_subscriptions where id = inv.subscription_id for update;
  start_at := greatest(now(), coalesce((select max(s.current_period_end) from public.trainer_saas_subscriptions s
                                         where s.trainer_id = inv.trainer_id and s.status = 'active' and s.id <> sub.id), now()));
  if sub.status = 'active' and sub.current_period_end > now() then start_at := sub.current_period_end; end if;
  end_at := start_at + case when inv.term = 'year' then interval '1 year' else interval '1 month' end;
  update public.trainer_saas_subscriptions set status = 'active', current_period_start = coalesce(case when status = 'active' then current_period_start end, start_at), current_period_end = end_at
   where id = sub.id;
  update public.trainer_saas_invoices set status = 'paid', paid_at = now(), period_start = start_at, period_end = end_at where id = inv.id returning * into inv;
  return inv;
end $$;

-- grants: reading usage is for the trainer themself (checked inside); everything that writes is the server's
revoke execute on function public.trainer_plan(uuid) from public, anon, authenticated;
revoke execute on function public.trainer_usage(uuid) from public, anon;
grant execute on function public.trainer_usage(uuid) to authenticated, service_role;
revoke execute on function public.take_seat(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.confirm_seat(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.archive_seat(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.make_quote(uuid, uuid, text, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.use_quote(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.reverse_fee(uuid, bigint, text) from public, anon, authenticated;
revoke execute on function public.activate_saas_invoice(uuid) from public, anon, authenticated;
grant execute on function public.trainer_plan(uuid), public.take_seat(uuid, uuid, text), public.confirm_seat(uuid, uuid), public.archive_seat(uuid, uuid, text),
  public.make_quote(uuid, uuid, text, bigint, boolean), public.use_quote(uuid, uuid), public.reverse_fee(uuid, bigint, text), public.activate_saas_invoice(uuid) to service_role;
revoke execute on function public.can_coach_online(uuid) from public, anon;
grant execute on function public.can_coach_online(uuid) to authenticated;

-- ------------------------------------------------------------------ the online coaching gates use can_coach_online
-- (identical to client_paid while trainer_v2 is off; client_paid itself is unchanged)
drop policy if exists "programs: trainer adds" on public.programs;
create policy "programs: trainer adds" on public.programs
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id) and public.can_coach_online(client_id));
create or replace function public.can_plan_meals(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (public.is_trainer_of(p_client) and public.can_coach_online(p_client))
      or (public.is_onsite_trainer_of(p_client) and not public.has_online_coach(p_client));
$$;
drop policy if exists "form_checks: client submits" on public.form_checks;
create policy "form_checks: client submits" on public.form_checks
  for insert to authenticated with check (client_id = (select auth.uid()) and status = 'pending' and public.can_coach_online(client_id));
drop policy if exists "meal_logs: trainer reads" on public.meal_logs;
create policy "meal_logs: trainer reads" on public.meal_logs
  for select to authenticated using (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.can_coach_online(client_id)));
drop policy if exists "meal_logs: trainer gives feedback" on public.meal_logs;
create policy "meal_logs: trainer gives feedback" on public.meal_logs
  for update to authenticated
  using (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.can_coach_online(client_id)))
  with check (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.can_coach_online(client_id)));
