-- =====================================================================
-- A coach asks for a higher price for online coaching (แพ็กเกจเทรนออนไลน์), with why and the proof; the admin approves
--   * coach_profile_requests gets kind 'online_price': changes = {prices: [{package_id, price}], reason, link?,
--     files: [{name, path}]} (satang; the coach's own kyc-docs folder, up to 5 files; a file or a link is needed).
--   * Approved, each price goes to coach_package_prices: what that coach's clients pay for the package from then on.
--     Never below the package's price (ราคากลาง, set at /admin/packages) nor above 5 times it: the server checks when
--     it is sent and when the admin approves, and the table refuses it (trigger). If the admin later raises a package
--     above a coach's price, clients pay the package price (the app takes the higher of the two).
--   * Payments already made keep their amount; renewals and new sales use the price of the day.
--   * The ที่ยิม price request (kind 'price', 20261201000000) and this one may wait at the same time.
-- Run after 20261201000000_price_requests.sql. Safe to run twice.
-- =====================================================================

alter table public.coach_profile_requests drop constraint if exists coach_profile_requests_kind_check;
alter table public.coach_profile_requests add constraint coach_profile_requests_kind_check
  check (kind in ('profile', 'bank', 'price', 'online_price'));

-- the reason and the proof every price request carries
create or replace function public.price_proof_ok(p_owner uuid, c jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(c ->> 'reason', ''))) not between 10 and 500 then return false; end if;
  if c ? 'link' and jsonb_typeof(c -> 'link') <> 'null' and not ((c ->> 'link') ~* '^https?://\S+$' and length(c ->> 'link') <= 300) then return false; end if;
  if c ? 'files' and not (jsonb_typeof(c -> 'files') = 'array' and jsonb_array_length(c -> 'files') <= 5 and public.cert_files_ok(p_owner, c -> 'files')) then return false; end if;
  if coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'files') = 'array' then c -> 'files' end), 0) = 0
     and coalesce(c ->> 'link', '') = '' then return false; end if;
  return true;
end $$;

-- the shape of an online price request: one price per package, whole satang (the floor is checked by the server)
create or replace function public.online_price_ask_ok(p_owner uuid, c jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  p jsonb;
  seen text[] := '{}';
begin
  if jsonb_typeof(c -> 'prices') is distinct from 'array' or jsonb_array_length(c -> 'prices') not between 1 and 20 then return false; end if;
  for p in select * from jsonb_array_elements(c -> 'prices') loop
    if jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'package_id') is distinct from 'string' or jsonb_typeof(p -> 'price') is distinct from 'number' then return false; end if;
    if (p ->> 'package_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    if (p ->> 'price')::numeric <> trunc((p ->> 'price')::numeric) or (p ->> 'price')::numeric not between 100 and 100000000 then return false; end if;
    if lower(p ->> 'package_id') = any(seen) then return false; end if;
    seen := seen || lower(p ->> 'package_id');
  end loop;
  return public.price_proof_ok(p_owner, c);
end $$;

alter table public.coach_profile_requests drop constraint if exists coach_profile_requests_online_price_ok;
alter table public.coach_profile_requests add constraint coach_profile_requests_online_price_ok
  check (kind <> 'online_price' or public.online_price_ask_ok(trainer_id, changes));

-- ---------------------------------------------------------------- a coach's approved online prices
create table if not exists public.coach_package_prices (
  trainer_id   uuid not null references public.profiles (id) on delete cascade,
  package_id   uuid not null references public.packages (id) on delete cascade,
  price_satang int not null check (price_satang between 100 and 100000000),
  note         text check (length(note) <= 300),
  approved_at  timestamptz not null default now(),
  approved_by  uuid references public.profiles (id) on delete set null,
  primary key (trainer_id, package_id)
);
alter table public.coach_package_prices enable row level security;

-- is this trainer my coach right now? (a client reads their coach's prices)
create or replace function public.is_my_coach(p_trainer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.client_id = (select auth.uid()) and r.trainer_id = p_trainer and r.status = 'active'
  );
$$;
revoke execute on function public.is_my_coach(uuid) from public, anon;
grant execute on function public.is_my_coach(uuid) to authenticated;

drop policy if exists "coach_package_prices: coach reads own" on public.coach_package_prices;
create policy "coach_package_prices: coach reads own" on public.coach_package_prices
  for select to authenticated using (trainer_id = (select auth.uid()));
drop policy if exists "coach_package_prices: client reads own coach" on public.coach_package_prices;
create policy "coach_package_prices: client reads own coach" on public.coach_package_prices
  for select to authenticated using (public.is_my_coach(trainer_id));
-- written only by the server when the admin approves (or sets a coach back to the standard price)
revoke all on public.coach_package_prices from anon, authenticated;
grant select on public.coach_package_prices to authenticated;

-- never below the package's price nor above 5 times it, whoever writes it
create or replace function public.coach_package_price_check()
returns trigger language plpgsql set search_path = '' as $$
declare
  std int;
begin
  select price_satang into std from public.packages where id = new.package_id;
  if std is null then raise exception 'ไม่พบแพ็กเกจ'; end if;
  if std <= 0 then raise exception 'แพ็กเกจฟรีตั้งราคาเฉพาะโค้ชไม่ได้'; end if;
  if new.price_satang < std then raise exception 'ต่ำกว่าราคากลางของแพ็กเกจ (% สตางค์) ไม่ได้', std; end if;
  if new.price_satang > std * 5 then raise exception 'สูงกว่าราคากลางเกิน 5 เท่า'; end if;
  return new;
end $$;
drop trigger if exists coach_package_prices_check on public.coach_package_prices;
create trigger coach_package_prices_check before insert or update on public.coach_package_prices
  for each row execute function public.coach_package_price_check();
