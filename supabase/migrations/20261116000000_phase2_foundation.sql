-- =====================================================================
-- Phase 2–3, step 1 (foundation): what the later steps build on, nothing a client can buy yet.
--   feature_switches   five more keys, all off: onsite (เทรนเนอร์ที่ยิม), find (หาเทรนเนอร์), gyms (ยิมพาร์ทเนอร์),
--                      quests (ภารกิจ), ads (โฆษณาและแคมเปญ). The admin page keeps them locked until their step ships.
--   platform_pricing   one row: platform fees and payout holds by trainer rank (online and ที่ยิม separately),
--                      the standard price below Gold (ราคากลาง), price ranges, pack discounts, the gym fee.
--                      Read by any signed-in user (the fee table is also in the trainer agreement); written only by
--                      the server after the admin check. A purchase keeps the fee it was bought under (payments.fee_pct).
--   gyms               the gyms the admin keeps: name, area, address, opening hours, what's inside, and the map
--                      position (from a Google Maps link) used later for check-ins and "near me".
--                      Signed-in users read active gyms; only the server writes.
-- Run after 20261115000000_guides.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- switches
alter table public.feature_switches drop constraint if exists feature_switches_key_check;
alter table public.feature_switches add constraint feature_switches_key_check
  check (key in ('athlete', 'client_tour', 'coach_tour', 'onsite', 'find', 'gyms', 'quests', 'ads'));
insert into public.feature_switches (key, enabled)
values ('onsite', false), ('find', false), ('gyms', false), ('quests', false), ('ads', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- pricing
create table if not exists public.platform_pricing (
  id         smallint primary key default 1 check (id = 1),
  -- the shape is checked by the app (src/lib/pricing.ts parsePricing); missing parts fall back to the defaults
  config     jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and length(config::text) <= 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.platform_pricing (id, config) values (1, '{}'::jsonb) on conflict (id) do nothing;

alter table public.platform_pricing enable row level security;
drop policy if exists "pricing: signed-in users read" on public.platform_pricing;
create policy "pricing: signed-in users read" on public.platform_pricing for select to authenticated using (true);
revoke all on public.platform_pricing from anon, authenticated;
grant select (id, config, updated_at) on public.platform_pricing to authenticated;

-- ---------------------------------------------------------------- gyms
create table if not exists public.gyms (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (length(trim(name)) between 2 and 80),
  area                 text check (length(area) <= 60),
  address              text check (length(address) <= 300),
  -- from the Google Maps link the admin pastes; both or neither
  lat                  double precision check (lat between -90 and 90),
  lng                  double precision check (lng between -180 and 180),
  maps_url             text check (length(maps_url) <= 500 and maps_url ~* '^https://\S+$'),
  open_hours           text check (length(open_hours) <= 60),
  amenities            text[] not null default '{}' check (cardinality(amenities) <= 15),
  -- what a walk-in pays at the counter (for gyms that don't sell in the app), satang
  counter_price_satang int not null default 0 check (counter_price_satang between 0 and 1000000),
  status               text not null default 'active' check (status in ('active', 'hidden')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);
create index if not exists gyms_status_name_idx on public.gyms (status, name);

alter table public.gyms enable row level security;
drop policy if exists "gyms: signed-in users read active" on public.gyms;
create policy "gyms: signed-in users read active" on public.gyms for select to authenticated using (status = 'active');
revoke all on public.gyms from anon, authenticated;
grant select (id, name, area, address, lat, lng, maps_url, open_hours, amenities, counter_price_satang, status) on public.gyms to authenticated;

create or replace function public.gyms_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.amenities := coalesce(new.amenities, '{}');
  return new;
end;
$$;
drop trigger if exists gyms_touch on public.gyms;
create trigger gyms_touch before insert or update on public.gyms for each row execute function public.gyms_touch();
