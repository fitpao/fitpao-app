-- =====================================================================
-- Phase 2–3, step 2: ยิมพาร์ทเนอร์ (gym partners)
--   gyms (more columns)  partner = sells in the app; paused; trainer_policy for outside trainers:
--                        member (ก, default) = a normal membership is enough, pass (ข) = the gym's monthly trainer
--                        pass, closed (ค) = no outside trainers; venue_fee_satang = what a client pays the gym per
--                        trainer session there (0 allowed; used from step 3)
--   gym_staff            accounts that run a gym (owner / staff); any account can be added by the admin
--   gym_products         what a gym sells: day (entries = 1), member, trainer (monthly trainer pass), pt (gym's own PT pack)
--   gym_orders           one purchase = one payment through the gateway (no row in payments: those are coaching
--                        packages); fee and hold are locked when paid; a code the counter scans
--   gym_checkins         every scan at the counter
--   gym_bank_accounts    where the gym's money goes; set by the gym owner only (the admin cannot change it)
--   payouts              now for trainers or gyms; the account number is kept encrypted (account_enc) so the admin
--                        can transfer by hand; trainer_bank_accounts gets account_enc too
--   gym_balance / request_gym_payout   the gym's wallet, mirroring trainer_balance / request_payout
-- Everything is written by the server (secret key) after its own checks; users read their own rows through RLS.
-- Run after 20261116000000_phase2_foundation.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- gyms: partner settings
alter table public.gyms
  add column if not exists partner          boolean not null default false,
  add column if not exists paused           boolean not null default false,
  add column if not exists trainer_policy   text not null default 'member',
  add column if not exists venue_fee_satang int not null default 0;
alter table public.gyms drop constraint if exists gyms_trainer_policy_check;
alter table public.gyms add constraint gyms_trainer_policy_check check (trainer_policy in ('member', 'pass', 'closed'));
alter table public.gyms drop constraint if exists gyms_venue_fee_check;
alter table public.gyms add constraint gyms_venue_fee_check check (venue_fee_satang between 0 and 1000000);
grant select (partner, paused, trainer_policy, venue_fee_satang) on public.gyms to authenticated;

-- ---------------------------------------------------------------- staff
create table if not exists public.gym_staff (
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role       text not null default 'staff' check (role in ('owner', 'staff')),
  added_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (gym_id, profile_id)
);
create index if not exists gym_staff_profile_idx on public.gym_staff (profile_id);
alter table public.gym_staff enable row level security;
drop policy if exists "gym staff: read own rows" on public.gym_staff;
create policy "gym staff: read own rows" on public.gym_staff for select to authenticated using (profile_id = (select auth.uid()));
revoke all on public.gym_staff from anon, authenticated;
grant select (gym_id, profile_id, role) on public.gym_staff to authenticated;

-- the signed-in account works at this gym (and is not suspended or erased)
create or replace function public.is_gym_staff(p_gym uuid, p_owner boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_staff s join public.profiles p on p.id = s.profile_id
    where s.gym_id = p_gym and s.profile_id = auth.uid() and p.suspended_at is null and p.erased_at is null
      and (not p_owner or s.role = 'owner')
  );
$$;
revoke execute on function public.is_gym_staff(uuid, boolean) from public, anon;
grant execute on function public.is_gym_staff(uuid, boolean) to authenticated;

-- staff also see their own gym while it is hidden
drop policy if exists "gyms: staff read own" on public.gyms;
create policy "gyms: staff read own" on public.gyms for select to authenticated using (public.is_gym_staff(id));

-- ---------------------------------------------------------------- products
create table if not exists public.gym_products (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms (id) on delete cascade,
  kind         text not null check (kind in ('day', 'member', 'trainer', 'pt')),
  name         text not null check (length(trim(name)) between 2 and 60),
  note         text check (length(note) <= 200),
  price_satang int not null check (price_satang between 100 and 10000000),
  -- how long it can be used from the day it is paid (day pass and PT: time to use the entries)
  days         int not null check (days between 1 and 400),
  -- entries it gives: day = 1, pt = sessions, member/trainer = unlimited (null)
  entries      int check (entries between 1 and 100),
  active       boolean not null default true,
  sort         int not null default 0 check (sort between 0 and 999),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((kind in ('day', 'pt')) = (entries is not null)),
  check (kind <> 'day' or entries = 1)
);
create index if not exists gym_products_gym_idx on public.gym_products (gym_id, kind, sort);
drop trigger if exists gym_products_updated_at on public.gym_products;
create trigger gym_products_updated_at before update on public.gym_products for each row execute function public.set_updated_at();
alter table public.gym_products enable row level security;
drop policy if exists "gym products: read on sale" on public.gym_products;
create policy "gym products: read on sale" on public.gym_products for select to authenticated using (
  (active and exists (select 1 from public.gyms g where g.id = gym_id and g.status = 'active' and g.partner and not g.paused))
  or public.is_gym_staff(gym_id)
);
revoke all on public.gym_products from anon, authenticated;
grant select (id, gym_id, kind, name, note, price_satang, days, entries, active, sort) on public.gym_products to authenticated;

-- ---------------------------------------------------------------- orders (each one is its own payment)
create table if not exists public.gym_orders (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  product_id    uuid references public.gym_products (id) on delete set null,
  buyer_id      uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('day', 'member', 'trainer', 'pt')),
  name          text not null check (length(name) between 1 and 60),        -- as sold
  price_satang  int not null check (price_satang between 100 and 10000000),
  days          int not null check (days between 1 and 400),
  entries_total int check (entries_total between 1 and 100),
  entries_used  int not null default 0 check (entries_used >= 0),
  -- locked when paid: the platform fee (%) and how long before the gym can withdraw it
  fee_pct       numeric(4, 1) check (fee_pct between 0 and 50),
  hold_days     int check (hold_days between 0 and 30),
  status        text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded', 'canceled')),
  provider      text not null,
  provider_ref  text,
  currency      text not null default 'THB',
  raw_event     jsonb,
  paid_at       timestamptz,
  refunded_at   timestamptz,
  starts_on     date,
  ends_on       date,
  -- what the counter scans (QR in the buyer's app); no 0/O/1/I
  code          text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  created_at    timestamptz not null default now(),
  check (entries_total is null or entries_used <= entries_total),
  check ((status in ('paid', 'refunded')) = (paid_at is not null and fee_pct is not null and hold_days is not null and starts_on is not null and ends_on is not null)),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists gym_orders_gym_idx on public.gym_orders (gym_id, paid_at desc);
create index if not exists gym_orders_buyer_idx on public.gym_orders (buyer_id, created_at desc);
create unique index if not exists gym_orders_provider_ref_idx on public.gym_orders (provider, provider_ref) where provider_ref is not null;
alter table public.gym_orders enable row level security;
drop policy if exists "gym orders: buyer reads own" on public.gym_orders;
create policy "gym orders: buyer reads own" on public.gym_orders for select to authenticated using (buyer_id = (select auth.uid()));
drop policy if exists "gym orders: staff read gym's" on public.gym_orders;
create policy "gym orders: staff read gym's" on public.gym_orders for select to authenticated using (status <> 'pending' and public.is_gym_staff(gym_id));
revoke all on public.gym_orders from anon, authenticated;
grant select (id, gym_id, product_id, buyer_id, kind, name, price_satang, days, entries_total, entries_used, fee_pct, hold_days, status, paid_at, refunded_at, starts_on, ends_on, code, created_at)
  on public.gym_orders to authenticated;

-- ---------------------------------------------------------------- counter check-ins
create table if not exists public.gym_checkins (
  id         bigint generated always as identity primary key,
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  order_id   uuid not null references public.gym_orders (id) on delete cascade,
  buyer_id   uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('day', 'member', 'trainer', 'pt')),
  used_entry boolean not null default false,
  staff_id   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists gym_checkins_gym_idx on public.gym_checkins (gym_id, created_at desc);
create index if not exists gym_checkins_order_idx on public.gym_checkins (order_id, created_at desc);
alter table public.gym_checkins enable row level security;
drop policy if exists "gym checkins: buyer reads own" on public.gym_checkins;
create policy "gym checkins: buyer reads own" on public.gym_checkins for select to authenticated using (buyer_id = (select auth.uid()));
drop policy if exists "gym checkins: staff read gym's" on public.gym_checkins;
create policy "gym checkins: staff read gym's" on public.gym_checkins for select to authenticated using (public.is_gym_staff(gym_id));
revoke all on public.gym_checkins from anon, authenticated;
grant select on public.gym_checkins to authenticated;

-- ---------------------------------------------------------------- where money goes
-- full account numbers are kept encrypted by the server (BANK_ACCOUNT_KEY) so the admin can transfer by hand;
-- browsers never read account_enc
alter table public.trainer_bank_accounts add column if not exists account_enc text;
create table if not exists public.gym_bank_accounts (
  gym_id        uuid primary key references public.gyms (id) on delete cascade,
  bank_code     text not null check (bank_code in ('kbank', 'scb', 'bbl', 'ktb', 'bay', 'ttb', 'gsb', 'uob')),
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  holder_name   text not null check (length(trim(holder_name)) between 2 and 80),
  account_enc   text,
  updated_by    uuid references public.profiles (id) on delete set null,
  updated_at    timestamptz not null default now()
);
alter table public.gym_bank_accounts enable row level security;
drop policy if exists "gym bank: staff read" on public.gym_bank_accounts;
create policy "gym bank: staff read" on public.gym_bank_accounts for select to authenticated using (public.is_gym_staff(gym_id, true));
revoke all on public.gym_bank_accounts from anon, authenticated;
grant select (gym_id, bank_code, account_last4, holder_name, updated_at) on public.gym_bank_accounts to authenticated;

-- payouts: a trainer's or a gym's, never both
alter table public.payouts add column if not exists gym_id uuid references public.gyms (id) on delete restrict;
alter table public.payouts add column if not exists account_enc text;
alter table public.payouts alter column trainer_id drop not null;
alter table public.payouts drop constraint if exists payouts_one_owner;
alter table public.payouts add constraint payouts_one_owner check (num_nonnulls(trainer_id, gym_id) = 1);
create index if not exists payouts_gym_idx on public.payouts (gym_id, requested_at desc) where gym_id is not null;
drop policy if exists "payouts: gym owner reads gym's" on public.payouts;
create policy "payouts: gym owner reads gym's" on public.payouts for select to authenticated using (gym_id is not null and public.is_gym_staff(gym_id, true));
revoke select on public.payouts from anon, authenticated;
grant select (id, trainer_id, gym_id, amount_satang, bank_code, account_last4, status, provider_ref, failure_reason, requested_at, paid_at) on public.payouts to authenticated;

-- a trainer's request now carries the encrypted account it is for (the admin transfers by hand)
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
  insert into public.payouts (trainer_id, amount_satang, bank_code, account_last4, account_enc)
  values (auth.uid(), p_amount, v_bank.bank_code, v_bank.account_last4, v_bank.account_enc)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- the gym's wallet
create or replace function public.gym_balance(p_gym uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select o.price_satang - round(o.price_satang * o.fee_pct / 100.0)::bigint as net,
           o.paid_at + make_interval(days => o.hold_days) <= now() as cleared
    from public.gym_orders o
    where o.gym_id = p_gym and o.status = 'paid'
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

-- the owner asks for a transfer: never more than the cleared balance, one request at a time per gym
create or replace function public.request_gym_payout(p_gym uuid, p_amount int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_bank  public.gym_bank_accounts;
  v_avail bigint;
  v_id    uuid;
begin
  if not public.is_gym_staff(p_gym, true) then
    raise exception 'เฉพาะเจ้าของยิม';
  end if;
  if p_amount is null or p_amount < 30000 then
    raise exception 'ถอนขั้นต่ำ 300 บาท';
  end if;
  perform pg_advisory_xact_lock(hashtext('gym-payout:' || p_gym::text));
  select * into v_bank from public.gym_bank_accounts where gym_id = p_gym;
  if not found then
    raise exception 'ยังไม่ได้เพิ่มบัญชีรับเงินของยิม';
  end if;
  select available into v_avail from public.gym_balance(p_gym);
  if p_amount > v_avail then
    raise exception 'ยอดถอนเกินยอดที่ถอนได้';
  end if;
  insert into public.payouts (gym_id, amount_satang, bank_code, account_last4, account_enc)
  values (p_gym, p_amount, v_bank.bank_code, v_bank.account_last4, v_bank.account_enc)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.request_gym_payout(uuid, int) from public, anon;
grant execute on function public.request_gym_payout(uuid, int) to authenticated;

grant select, insert, update, delete on public.gym_staff, public.gym_products, public.gym_orders, public.gym_checkins, public.gym_bank_accounts to service_role;
grant usage, select on all sequences in schema public to service_role;
