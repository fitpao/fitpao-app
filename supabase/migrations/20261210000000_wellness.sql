-- =====================================================================
-- เฟส 4 Wellness (README 6.46): physiotherapists, dietitians, massage and yoga/pilates teachers on the same booking
-- system as trainers. One feature switch per kind (all off to start). The team adds and edits every provider in the
-- back office; a provider who has an account sees their bookings at /provider. Stage 1: the client books in the app
-- and pays at the venue; ฟิตเป้า bills its fee on bookings that took place (fee_pct kept on each booking).
-- Run after 20261209010000_care_tools.sql. Safe to run twice.
-- =====================================================================

alter table public.feature_switches drop constraint if exists feature_switches_key_check;
alter table public.feature_switches add constraint feature_switches_key_check
  check (key in ('athlete', 'client_tour', 'coach_tour', 'onsite', 'find', 'gyms', 'quests', 'ads',
                 'wellness_physio', 'wellness_diet', 'wellness_massage', 'wellness_yoga'));
insert into public.feature_switches (key, enabled)
values ('wellness_physio', false), ('wellness_diet', false), ('wellness_massage', false), ('wellness_yoga', false)
on conflict (key) do nothing;

create table if not exists public.wellness_providers (
  id                  uuid primary key default gen_random_uuid(),
  kind                text not null check (kind in ('physio', 'diet', 'massage', 'yoga')),
  name                text not null check (length(trim(name)) between 1 and 80),
  headline            text check (length(headline) <= 120),
  about               text check (length(about) <= 1000),
  area                text check (length(area) <= 60),
  address             text check (length(address) <= 200),
  maps_url            text check (maps_url ~ '^https://' and length(maps_url) <= 300),
  venues              text[] not null default '{}' check (venues <@ array['clinic', 'studio', 'shop', 'home', 'online'] and cardinality(venues) between 1 and 5),
  licence_no          text check (length(licence_no) <= 60),
  licence_expires     date,
  licence_verified_at timestamptz,
  licence_verified_by uuid references public.profiles (id) on delete set null,
  owner_id            uuid references public.profiles (id) on delete set null,   -- sees the bookings at /provider
  fee_pct             int not null default 10 check (fee_pct between 0 and 50),
  status              text not null default 'draft' check (status in ('draft', 'active', 'hidden')),
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
-- where each kind may work: massage only at a licensed shop (never at home), physio at the clinic or home, the dietitian
-- at the clinic or online, yoga at the studio or online
alter table public.wellness_providers drop constraint if exists wellness_providers_kind_venues;
alter table public.wellness_providers add constraint wellness_providers_kind_venues check (
  (kind = 'physio' and venues <@ array['clinic', 'home']) or (kind = 'diet' and venues <@ array['clinic', 'online'])
  or (kind = 'massage' and venues <@ array['shop']) or (kind = 'yoga' and venues <@ array['studio', 'online']));
create index if not exists wellness_providers_kind_idx on public.wellness_providers (kind, status);
create index if not exists wellness_providers_owner_idx on public.wellness_providers (owner_id);

create table if not exists public.wellness_services (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.wellness_providers (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 80),
  minutes      int not null check (minutes between 15 and 240 and minutes % 15 = 0),
  price_satang int not null check (price_satang between 0 and 10000000),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists wellness_services_provider_idx on public.wellness_services (provider_id);

create table if not exists public.wellness_hours (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.wellness_providers (id) on delete cascade,
  dow         int not null check (dow between 1 and 7),          -- Monday 1
  start_min   int not null check (start_min between 0 and 1440),
  end_min     int not null check (end_min between 0 and 1440),
  check (end_min - start_min >= 30)
);
create index if not exists wellness_hours_provider_idx on public.wellness_hours (provider_id);

create table if not exists public.wellness_bookings (
  id               uuid primary key default gen_random_uuid(),
  provider_id      uuid not null references public.wellness_providers (id) on delete restrict,
  service_id       uuid not null references public.wellness_services (id) on delete restrict,
  client_id        uuid not null references public.profiles (id) on delete cascade,
  starts_at        timestamptz not null,
  minutes          int not null check (minutes between 15 and 240),
  price_satang     int not null check (price_satang >= 0),     -- as it was when booked
  fee_pct          int not null check (fee_pct between 0 and 50),
  status           text not null default 'booked' check (status in ('booked', 'done', 'canceled', 'late_cancel', 'no_show')),
  note             text check (length(note) <= 500),           -- the client's reason or goal
  share_health     boolean not null default false,             -- the client let this provider read their health answers for it
  provider_note    text check (length(provider_note) <= 1000), -- advice after the visit, the client reads it
  private_note     text check (length(private_note) <= 2000),  -- the provider's own record (never shown to the client)
  canceled_by      uuid references public.profiles (id) on delete set null,
  closed_at        timestamptz,
  reminded_soon_at timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists wellness_bookings_provider_idx on public.wellness_bookings (provider_id, starts_at);
create index if not exists wellness_bookings_client_idx on public.wellness_bookings (client_id, starts_at);

-- shown to clients: its kind switched on, active, a checked licence that hasn't run out (yoga may have none)
create or replace function public.wellness_listable(p_provider uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wellness_providers p
    where p.id = p_provider and p.status = 'active' and public.feature_on('wellness_' || p.kind)
      and ((p.kind = 'yoga' and coalesce(p.licence_no, '') = '')
           or (p.licence_verified_at is not null and (p.licence_expires is null or p.licence_expires >= (now() at time zone 'Asia/Bangkok')::date)))
  );
$$;
revoke execute on function public.wellness_listable(uuid) from public, anon;
grant execute on function public.wellness_listable(uuid) to authenticated;

alter table public.wellness_providers enable row level security;
alter table public.wellness_services enable row level security;
alter table public.wellness_hours enable row level security;
alter table public.wellness_bookings enable row level security;
drop policy if exists "wellness_providers: listed or own" on public.wellness_providers;
create policy "wellness_providers: listed or own" on public.wellness_providers for select to authenticated
  using (public.wellness_listable(id) or owner_id = (select auth.uid()));
drop policy if exists "wellness_services: of a readable provider" on public.wellness_services;
create policy "wellness_services: of a readable provider" on public.wellness_services for select to authenticated
  using (exists (select 1 from public.wellness_providers p where p.id = provider_id and (public.wellness_listable(p.id) or p.owner_id = (select auth.uid()))));
drop policy if exists "wellness_hours: of a readable provider" on public.wellness_hours;
create policy "wellness_hours: of a readable provider" on public.wellness_hours for select to authenticated
  using (exists (select 1 from public.wellness_providers p where p.id = provider_id and (public.wellness_listable(p.id) or p.owner_id = (select auth.uid()))));
drop policy if exists "wellness_bookings: client or provider" on public.wellness_bookings;
create policy "wellness_bookings: client or provider" on public.wellness_bookings for select to authenticated
  using (client_id = (select auth.uid()) or exists (select 1 from public.wellness_providers p where p.id = provider_id and p.owner_id = (select auth.uid())));
alter table public.wellness_bookings add column if not exists private_note text check (length(private_note) <= 2000);
revoke all on public.wellness_providers, public.wellness_services, public.wellness_hours, public.wellness_bookings from anon, authenticated;
grant select on public.wellness_providers, public.wellness_services, public.wellness_hours to authenticated;
-- every column but the provider's own record, which only the server reads (for the provider who owns it)
grant select (id, provider_id, service_id, client_id, starts_at, minutes, price_satang, fee_pct, status, note, share_health,
              provider_note, canceled_by, closed_at, reminded_soon_at, created_at) on public.wellness_bookings to authenticated;
grant select, insert, update, delete on public.wellness_providers, public.wellness_services, public.wellness_hours, public.wellness_bookings to service_role;

-- book a service (the server calls it after checking the client): the time inside the hours, not overlapping the
-- provider's other bookings or the client's, an hour to 21 days ahead; price and fee kept as they are now
create or replace function public.book_wellness(p_service uuid, p_start timestamptz, p_client uuid, p_note text, p_share boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.wellness_services;
  p public.wellness_providers;
  b_start timestamptz := p_start;
  b_end timestamptz;
  local timestamp := p_start at time zone 'Asia/Bangkok';
  m int := extract(hour from local)::int * 60 + extract(minute from local)::int;
  d int := extract(isodow from local)::int;
  v uuid;
begin
  select * into s from public.wellness_services where id = p_service;
  if not found or not s.active then raise exception 'บริการนี้ยังจองไม่ได้'; end if;
  select * into p from public.wellness_providers where id = s.provider_id for update;
  if not public.wellness_listable(p.id) then raise exception 'บริการนี้ยังจองไม่ได้'; end if;
  if p_start < now() + interval '60 minutes' or p_start > now() + interval '21 days' then raise exception 'จองล่วงหน้า 1 ชั่วโมงถึง 21 วัน'; end if;
  if m % 30 <> 0 then raise exception 'เลือกเวลาตามที่แสดง'; end if;
  b_end := b_start + make_interval(mins => s.minutes);
  if not exists (select 1 from public.wellness_hours h where h.provider_id = p.id and h.dow = d and h.start_min <= m and m + s.minutes <= h.end_min) then
    raise exception 'นอกเวลาเปิดรับนัด';
  end if;
  if exists (select 1 from public.wellness_bookings b where b.provider_id = p.id and b.status = 'booked'
             and b.starts_at < b_end and b.starts_at + make_interval(mins => b.minutes) > b_start) then
    raise exception 'เวลานี้ไม่ว่างแล้ว เลือกเวลาอื่น';
  end if;
  if exists (select 1 from public.wellness_bookings b where b.client_id = p_client and b.status = 'booked'
             and b.starts_at < b_end and b.starts_at + make_interval(mins => b.minutes) > b_start) then
    raise exception 'คุณมีนัดอื่นในเวลานี้แล้ว';
  end if;
  insert into public.wellness_bookings (provider_id, service_id, client_id, starts_at, minutes, price_satang, fee_pct, note, share_health)
  values (p.id, s.id, p_client, p_start, s.minutes, s.price_satang, p.fee_pct, nullif(trim(coalesce(p_note, '')), ''),
          coalesce(p_share, false) and p.kind in ('physio', 'diet'))
  returning id into v;
  return v;
end $$;
revoke execute on function public.book_wellness(uuid, timestamptz, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.book_wellness(uuid, timestamptz, uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------- ส่งต่อ: a trainer sends a client to a provider
-- The client agrees first (and chooses whether their health answers go along); the provider answers the trainer:
-- go on as usual, go on with limits, or rest first (until a date).
create table if not exists public.wellness_referrals (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.profiles (id) on delete cascade,
  from_id       uuid not null references public.profiles (id) on delete cascade,      -- the trainer
  provider_id   uuid not null references public.wellness_providers (id) on delete cascade,
  reason        text not null check (length(reason) between 5 and 500),
  share_health  boolean not null default false,
  status        text not null default 'asked' check (status in ('asked', 'sent', 'declined', 'answered', 'closed')),
  answer        text check (answer in ('ok', 'limits', 'rest')),
  answer_note   text check (length(answer_note) <= 1000),
  answer_until  date,
  answered_by   uuid references public.profiles (id) on delete set null,
  decided_at    timestamptz,
  answered_at   timestamptz,
  created_at    timestamptz not null default now(),
  check ((status = 'answered') = (answer is not null))
);
create index if not exists wellness_referrals_client_idx on public.wellness_referrals (client_id, created_at desc);
create index if not exists wellness_referrals_from_idx on public.wellness_referrals (from_id, created_at desc);
create index if not exists wellness_referrals_provider_idx on public.wellness_referrals (provider_id, status);
create unique index if not exists wellness_referrals_one_open on public.wellness_referrals (client_id, provider_id) where status in ('asked', 'sent');
alter table public.wellness_referrals enable row level security;
drop policy if exists "wellness_referrals: who it's about" on public.wellness_referrals;
create policy "wellness_referrals: who it's about" on public.wellness_referrals for select to authenticated
  using (client_id = (select auth.uid()) or from_id = (select auth.uid())
         or (status in ('sent', 'answered', 'closed') and exists (select 1 from public.wellness_providers p where p.id = provider_id and p.owner_id = (select auth.uid()))));
revoke all on public.wellness_referrals from anon, authenticated;
grant select on public.wellness_referrals to authenticated;
grant select, insert, update, delete on public.wellness_referrals to service_role;
