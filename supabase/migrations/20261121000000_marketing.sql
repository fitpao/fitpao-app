-- =====================================================================
-- Phase 3, step 6: marketing (ดีล แคมเปญ โฆษณา) + the two quest pieces left from step 5
--   fitness_tests     the trainer's fitness test at the gym (push-up, plank, sit-and-reach, step test; resting pulse and
--                     blood pressure as a pre-test screen — health data: the client and the trainer who recorded it read
--                     it, only a trainer with a paid pack for that client records it)
--   quests            + "แกร่งขึ้นจริง" (a retest one band better) and sponsor quests (a partner's label, a partner's code
--                     as the reward)
--   promo_partners    brands, banks, clinics that give clients codes (the admin adds them; logos in the public bucket promo)
--   campaigns         sale events the platform runs; partner gyms and verified trainers join with a discount in the
--                     campaign's range. A festival: the platform pays part of every participant's discount (subsidy).
--   vouchers          a partner's code: used in the app at checkout (the partner pays it, the seller still gets the full
--                     price) or at the partner's own shop (the code is shown to clients who collected it). Quota, dates.
--   voucher_claims    a client's collected code; held for 30 minutes by a pending checkout, used once when paid
--   ads               self-serve ads by partner gyms and verified trainers: home banner or top of search, always labelled
--                     โฆษณา; reviewed by the admin BEFORE paying (nothing to refund on a rejection); paid through the gateway
--   ad_stats          views and clicks per day
--   gym_orders, session_packs: list price, campaign discount, platform subsidy and partner code on each sale; the
--                     seller's part (and the wallets) = what the client paid + subsidy + partner code, less the fee
-- Run after 20261120000000_reviews_quests.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- fitness tests at the gym
create table if not exists public.fitness_tests (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles (id) on delete cascade,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  rhr        smallint check (rhr between 30 and 220),            -- resting pulse, bpm
  sys        smallint check (sys between 60 and 260),            -- blood pressure, mmHg
  dia        smallint check (dia between 30 and 160),
  pushup     smallint check (pushup between 0 and 300),          -- reps
  plank      smallint check (plank between 0 and 1800),          -- seconds
  reach      numeric(4, 1) check (reach between -50 and 60),     -- cm past the toes
  step       smallint check (step between 40 and 220),           -- pulse 1 minute after a 3-minute step test
  posture    text[] not null default '{}' check (cardinality(posture) <= 10),
  note       text check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  unique (client_id, day),
  check (client_id <> trainer_id),
  check (num_nonnulls(pushup, plank, reach, step, rhr, sys) >= 1)
);
create index if not exists fitness_tests_client_idx on public.fitness_tests (client_id, day desc);
create or replace function public.fitness_tests_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.session_packs k where k.client_id = new.client_id and k.trainer_id = new.trainer_id and k.status = 'paid') then
    raise exception 'only a trainer with a paid pack for this client records their tests';
  end if;
  return new;
end $$;
drop trigger if exists fitness_tests_guard on public.fitness_tests;
create trigger fitness_tests_guard before insert or update on public.fitness_tests for each row execute function public.fitness_tests_guard();
alter table public.fitness_tests enable row level security;
drop policy if exists "fitness tests: client reads own" on public.fitness_tests;
create policy "fitness tests: client reads own" on public.fitness_tests for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "fitness tests: trainer reads what they recorded" on public.fitness_tests;
create policy "fitness tests: trainer reads what they recorded" on public.fitness_tests for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.fitness_tests from anon, authenticated;
grant select on public.fitness_tests to authenticated;
grant select, insert, update, delete on public.fitness_tests to service_role;

-- ---------------------------------------------------------------- partners and their codes
create table if not exists public.promo_partners (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 2 and 60),
  kind       text not null check (kind in ('brand', 'bank', 'clinic', 'other')),
  color      text not null default '#14345c' check (color ~ '^#[0-9a-fA-F]{6}$'),
  logo_path  text check (length(logo_path) <= 200),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.promo_partners enable row level security;
drop policy if exists "partners: signed-in users read active" on public.promo_partners;
create policy "partners: signed-in users read active" on public.promo_partners for select to authenticated using (active);
revoke all on public.promo_partners from anon, authenticated;
grant select on public.promo_partners to authenticated;
grant select, insert, update, delete on public.promo_partners to service_role;

create table if not exists public.vouchers (
  id         uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.promo_partners (id) on delete restrict,
  kind       text not null check (kind in ('pct', 'amount')),
  value      int not null,
  max_off    int check (max_off between 100 and 10000000),            -- pct codes: the most it takes off
  min_spend  int not null default 0 check (min_spend between 0 and 100000000),
  use_at     text not null check (use_at in ('app', 'partner')),
  applies_to text[] not null default '{}' check (applies_to <@ array['day', 'member', 'pt', 'pack']),
  code       text check (code ~ '^[A-Z0-9-]{3,20}$'),                 -- partner codes: what the client types at the shop
  detail     text not null check (length(trim(detail)) between 2 and 140),
  quota      int not null check (quota between 1 and 1000000),
  starts_on  date not null,
  ends_on    date not null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check ((kind = 'pct' and value between 1 and 90) or (kind = 'amount' and value between 100 and 10000000)),
  check (kind = 'pct' or max_off is null),
  check ((use_at = 'app') = (cardinality(applies_to) > 0)),
  check ((use_at = 'partner') = (code is not null))
);
alter table public.vouchers enable row level security;
drop policy if exists "vouchers: signed-in users read active" on public.vouchers;
create policy "vouchers: signed-in users read active" on public.vouchers for select to authenticated using (active);
revoke all on public.vouchers from anon, authenticated;
-- the code a client types at a partner's shop is shown (by the server) only to clients who collected it
grant select (id, partner_id, kind, value, max_off, min_spend, use_at, applies_to, detail, quota, starts_on, ends_on, active) on public.vouchers to authenticated;
grant select, insert, update, delete on public.vouchers to service_role;

create table if not exists public.voucher_claims (
  id         uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers (id) on delete restrict,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  source     text not null default 'collect' check (source in ('collect', 'quest')),
  created_at timestamptz not null default now(),
  held_by    uuid,                                       -- a pending checkout using it (gym order or session pack)
  held_until timestamptz,
  used_at    timestamptz,
  used_kind  text check (used_kind in ('gym_order', 'pack')),
  used_id    uuid,
  off_satang int check (off_satang between 0 and 10000000),
  unique (voucher_id, client_id),
  check ((used_at is null) = (used_kind is null) and (used_at is null) = (used_id is null))
);
create index if not exists voucher_claims_client_idx on public.voucher_claims (client_id, created_at desc);
alter table public.voucher_claims enable row level security;
drop policy if exists "voucher claims: read own" on public.voucher_claims;
create policy "voucher claims: read own" on public.voucher_claims for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.voucher_claims from anon, authenticated;
grant select on public.voucher_claims to authenticated;
grant select, insert, update, delete on public.voucher_claims to service_role;

-- collect a code: one per client, never past the quota (the voucher row is locked while counting)
create or replace function public.claim_voucher(p_voucher uuid, p_client uuid, p_source text default 'collect')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v record; n int; cid uuid; today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select * into v from public.vouchers where id = p_voucher for update;
  if v is null or not v.active or today < v.starts_on or today > v.ends_on
     or not exists (select 1 from public.promo_partners p where p.id = v.partner_id and p.active) then
    raise exception 'this code is not available';
  end if;
  select id into cid from public.voucher_claims where voucher_id = p_voucher and client_id = p_client;
  if cid is not null then return cid; end if;
  select count(*) into n from public.voucher_claims where voucher_id = p_voucher;
  if n >= v.quota then raise exception 'all codes have been collected'; end if;
  insert into public.voucher_claims (voucher_id, client_id, source) values (p_voucher, p_client, p_source) returning id into cid;
  return cid;
end $$;
revoke execute on function public.claim_voucher(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_voucher(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------- campaigns
create table if not exists public.campaigns (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(trim(title)) between 2 and 60),
  subtitle     text check (length(subtitle) <= 140),
  starts_on    date not null,
  ends_on      date not null,
  min_pct      int not null check (min_pct between 5 and 70),
  max_pct      int not null check (max_pct between 5 and 70),
  covers       text[] not null check (cardinality(covers) > 0 and covers <@ array['day', 'member', 'pt', 'pack']),
  festival     boolean not null default false,
  platform_pct int not null default 0 check (platform_pct between 0 and 30),   -- festival: the platform pays this many points of each discount
  banner_path  text check (length(banner_path) <= 200),
  partner_id   uuid references public.promo_partners (id) on delete set null,
  tone1        text not null default '#ff7a45' check (tone1 ~ '^#[0-9a-fA-F]{6}$'),
  tone2        text not null default '#e2461c' check (tone2 ~ '^#[0-9a-fA-F]{6}$'),
  active       boolean not null default true,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on <= starts_on + 90),
  check (max_pct >= min_pct),
  check (festival or platform_pct = 0),
  check (platform_pct <= min_pct)
);
alter table public.campaigns enable row level security;
drop policy if exists "campaigns: signed-in users read active" on public.campaigns;
create policy "campaigns: signed-in users read active" on public.campaigns for select to authenticated using (active);
revoke all on public.campaigns from anon, authenticated;
grant select on public.campaigns to authenticated;
grant select, insert, update, delete on public.campaigns to service_role;

create table if not exists public.campaign_joins (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  gym_id      uuid references public.gyms (id) on delete cascade,
  trainer_id  uuid references public.profiles (id) on delete cascade,
  pct         int not null,
  joined_by   uuid references public.profiles (id) on delete set null,
  joined_at   timestamptz not null default now(),
  check (num_nonnulls(gym_id, trainer_id) = 1),
  unique (campaign_id, gym_id),
  unique (campaign_id, trainer_id)
);
-- the discount stays inside the campaign's range
create or replace function public.campaign_joins_guard()
returns trigger language plpgsql set search_path = '' as $$
declare c record;
begin
  select min_pct, max_pct, ends_on into c from public.campaigns where id = new.campaign_id;
  if new.pct < c.min_pct or new.pct > c.max_pct then raise exception 'the discount is outside the campaign range'; end if;
  return new;
end $$;
drop trigger if exists campaign_joins_guard on public.campaign_joins;
create trigger campaign_joins_guard before insert or update on public.campaign_joins for each row execute function public.campaign_joins_guard();
alter table public.campaign_joins enable row level security;
drop policy if exists "campaign joins: read own" on public.campaign_joins;
create policy "campaign joins: read own" on public.campaign_joins for select to authenticated
  using (trainer_id = (select auth.uid()) or (gym_id is not null and public.is_gym_staff(gym_id)));
revoke all on public.campaign_joins from anon, authenticated;
grant select on public.campaign_joins to authenticated;
grant select, insert, update, delete on public.campaign_joins to service_role;

-- ---------------------------------------------------------------- what each sale carried
alter table public.gym_orders
  add column if not exists list_satang        int check (list_satang between 100 and 10000000),
  add column if not exists campaign_id        uuid references public.campaigns (id) on delete set null,
  add column if not exists discount_pct       int check (discount_pct between 0 and 70),
  add column if not exists subsidy_satang     int not null default 0 check (subsidy_satang between 0 and 10000000),
  add column if not exists voucher_claim_id   uuid references public.voucher_claims (id) on delete set null,
  add column if not exists voucher_off_satang int not null default 0 check (voucher_off_satang between 0 and 10000000);
alter table public.session_packs
  add column if not exists list_satang        int check (list_satang between 100 and 100000000),
  add column if not exists campaign_id        uuid references public.campaigns (id) on delete set null,
  add column if not exists discount_pct       int check (discount_pct between 0 and 70),
  add column if not exists subsidy_satang     int not null default 0 check (subsidy_satang between 0 and 100000000),
  add column if not exists voucher_claim_id   uuid references public.voucher_claims (id) on delete set null,
  add column if not exists voucher_off_satang int not null default 0 check (voucher_off_satang between 0 and 100000000);
grant select (list_satang, discount_pct, voucher_off_satang) on public.gym_orders to authenticated;
grant select (list_satang, discount_pct, voucher_off_satang) on public.session_packs to authenticated;

-- the gym's wallet: what the client paid + festival subsidy + partner code, less the fee
create or replace function public.gym_balance(p_gym uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select x.gross - round(x.gross * x.fee_pct / 100.0)::bigint as net, x.cleared
    from (
      select (o.price_satang + o.subsidy_satang + o.voucher_off_satang)::bigint as gross, o.fee_pct,
             o.paid_at + make_interval(days => o.hold_days) <= now() as cleared
      from public.gym_orders o where o.gym_id = p_gym and o.status = 'paid'
    ) x
    union all
    select x.part - round(x.part * x.gym_fee_pct / 100.0)::bigint,
           x.paid_at + make_interval(days => x.gym_hold_days) <= now()
    from (
      select (k.venue_fee_satang * (k.sessions - k.refunded_sessions))::bigint as part, k.gym_fee_pct, k.gym_hold_days, k.paid_at
      from public.session_packs k where k.gym_id = p_gym and k.status = 'paid' and k.venue_fee_satang > 0
    ) x
  ), o as (
    select status, amount_satang from public.payouts where gym_id = p_gym and status <> 'failed'
  )
  select
    greatest(0, coalesce((select sum(net) from e where cleared), 0) - coalesce((select sum(amount_satang) from o), 0))::bigint,
    coalesce((select sum(net) from e where not cleared), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'processing'), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'paid'), 0)::bigint;
$$;
revoke execute on function public.gym_balance(uuid) from public, anon, authenticated;

-- the trainer's wallet: the pack part as above (refunded sessions taken back proportionally), travel in full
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
      select y.gross - round(y.gross * y.refunded_sessions / y.sessions::numeric)::bigint as part, y.travel, y.fee_pct, y.hold_days, y.paid_at
      from (
        select (k.price_satang + k.subsidy_satang + k.voucher_off_satang)::bigint as gross, k.refunded_sessions, k.sessions,
               (k.travel_fee_satang * (k.sessions - k.refunded_sessions))::bigint as travel, k.fee_pct, k.hold_days, k.paid_at
        from public.session_packs k where k.trainer_id = p_trainer and k.status = 'paid'
      ) y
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

-- ---------------------------------------------------------------- ads
create table if not exists public.ads (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid references public.gyms (id) on delete cascade,
  trainer_id    uuid references public.profiles (id) on delete cascade,
  placement     text not null check (placement in ('home', 'search')),
  headline      text not null check (length(trim(headline)) between 4 and 40),
  body          text check (length(body) <= 80),
  cta           text not null check (cta in ('ดูยิม', 'ซื้อบัตร', 'สมัครสมาชิก', 'ดูโปรไฟล์', 'จองเลย', 'ทดลองเทรน')),
  tone          text not null default 'navy' check (tone in ('navy', 'orange', 'green')),
  goals         text[] not null default '{}' check (goals <@ array['fat_loss', 'recomp', 'muscle_gain', 'health']),
  daily_satang  int not null check (daily_satang between 5000 and 1000000),
  days          int not null check (days between 1 and 60),
  amount_satang int not null,
  status        text not null default 'review' check (status in ('review', 'approved', 'rejected', 'active', 'paused', 'canceled')),
  flags         text[] not null default '{}',
  note          text check (length(note) <= 300),                 -- the admin's note to the owner
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  starts_on     date,
  ends_on       date,
  provider      text,
  provider_ref  text,
  currency      text not null default 'THB',
  raw_event     jsonb,
  paid_at       timestamptz,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (num_nonnulls(gym_id, trainer_id) = 1),
  check (amount_satang = daily_satang * days),
  check ((status in ('active', 'paused')) = (paid_at is not null) or status = 'canceled'),
  check (paid_at is null or (starts_on is not null and ends_on = starts_on + (days - 1))),
  check (status not in ('approved', 'rejected') or reviewed_at is not null)
);
create index if not exists ads_running_idx on public.ads (placement, status, ends_on);
alter table public.ads enable row level security;
drop policy if exists "ads: owners read own" on public.ads;
create policy "ads: owners read own" on public.ads for select to authenticated
  using (trainer_id = (select auth.uid()) or (gym_id is not null and public.is_gym_staff(gym_id)));
revoke all on public.ads from anon, authenticated;
grant select (id, gym_id, trainer_id, placement, headline, body, cta, tone, goals, daily_satang, days, amount_satang, status, flags, note, reviewed_at, starts_on, ends_on, paid_at, created_at) on public.ads to authenticated;
grant select, insert, update, delete on public.ads to service_role;

create table if not exists public.ad_stats (
  ad_id  uuid not null references public.ads (id) on delete cascade,
  day    date not null,
  views  int not null default 0 check (views >= 0),
  clicks int not null default 0 check (clicks >= 0),
  primary key (ad_id, day)
);
alter table public.ad_stats enable row level security;
revoke all on public.ad_stats from anon, authenticated;
grant select, insert, update, delete on public.ad_stats to service_role;
create or replace function public.ad_count(p_ad uuid, p_click boolean)
returns void language sql security definer set search_path = '' as $$
  insert into public.ad_stats (ad_id, day, views, clicks)
  values (p_ad, (now() at time zone 'Asia/Bangkok')::date, case when p_click then 0 else 1 end, case when p_click then 1 else 0 end)
  on conflict (ad_id, day) do update set views = public.ad_stats.views + excluded.views, clicks = public.ad_stats.clicks + excluded.clicks;
$$;
revoke execute on function public.ad_count(uuid, boolean) from public, anon, authenticated;
grant execute on function public.ad_count(uuid, boolean) to service_role;

-- ---------------------------------------------------------------- quests: the retest quest and sponsors
alter table public.quests
  add column if not exists partner_id        uuid references public.promo_partners (id) on delete restrict,
  add column if not exists reward_voucher_id uuid references public.vouchers (id) on delete restrict;
alter table public.quests drop constraint if exists quests_kind_check;
alter table public.quests add constraint quests_kind_check check (kind in ('explore', 'consistency', 'progress', 'buddy', 'season', 'gym', 'sponsor'));
alter table public.quests drop constraint if exists quests_metric_check;
alter table public.quests add constraint quests_metric_check check (metric in ('new_gyms', 'partner_gyms', 'train_days', 'no_miss', 'buddy', 'checkin_days', 'gym_visits', 'week_days', 'retest_up'));
alter table public.quests drop constraint if exists quests_sponsor_check;
alter table public.quests add constraint quests_sponsor_check check (
  (kind = 'sponsor') = (partner_id is not null)
  and (reward_voucher_id is null or kind = 'sponsor')
);
grant select (partner_id, reward_voucher_id) on public.quests to authenticated;

alter table public.quest_claims add column if not exists voucher_claim_id uuid references public.voucher_claims (id) on delete set null;

insert into public.quests (code, kind, title, description, metric, target, period, xp) values
  ('stronger', 'progress', 'แกร่งขึ้นจริง', 'ทดสอบสมรรถภาพซ้ำกับเทรนเนอร์แล้วดีขึ้นหนึ่งระดับ เช่น วิดพื้นจาก "พอใช้" เป็น "ดี"', 'retest_up', 1, 'once', 30)
on conflict (code) do nothing;

-- ---------------------------------------------------------------- pictures for campaigns and partner logos (public, the server uploads)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('promo', 'promo', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- the admin's browser uploads them (promo/campaigns/…, promo/partners/…); everyone can view them
drop policy if exists "promo: admin uploads" on storage.objects;
create policy "promo: admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'promo' and public.my_role() = 'admin' and (storage.foldername(name))[1] in ('campaigns', 'partners'));

-- ---------------------------------------------------------------- a client's choice about ads
-- ads may be picked by the goal the client set in the intake (fat loss, muscle gain…); the client can turn that off
create table if not exists public.ad_prefs (
  client_id    uuid primary key references public.profiles (id) on delete cascade,
  use_goal     boolean not null default true,
  updated_at   timestamptz not null default now()
);
alter table public.ad_prefs enable row level security;
drop policy if exists "ad prefs: read own" on public.ad_prefs;
create policy "ad prefs: read own" on public.ad_prefs for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.ad_prefs from anon, authenticated;
grant select on public.ad_prefs to authenticated;
grant select, insert, update, delete on public.ad_prefs to service_role;

grant usage, select on all sequences in schema public to service_role;
