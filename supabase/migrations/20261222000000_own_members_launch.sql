-- ============================================================================================================
-- 20261222000000_own_members_launch.sql (README 6.71): ready to launch for freelance trainers.
--   1. own_packs / own_pack_uses   "สมาชิกของฉัน": packages a trainer sells OUTSIDE the app to their own clients
--      (in the app or not): sessions or time, expiry, each session used with the client's e-signature on the trainer's
--      phone, renewal. No money moves through FitPao; it's the trainer's own book (receipts: 6.67).
--   2. launch prices for trainer plans, set by an admin: a launch price until a date, optionally kept for as long as
--      the trainer renews ("ราคานี้ตลอดไป"); the price is fixed on the subscription when bought.
-- Additive only; safe to run twice. Run after 20261221000000_trainer_v2_hybrid.sql.
-- ============================================================================================================

-- ------------------------------------------------------------------ 1. the trainer's own members and packages
create table if not exists public.own_packs (
  id            uuid primary key default gen_random_uuid(),
  trainer_id    uuid not null references public.profiles (id) on delete cascade,
  client_id     uuid references public.profiles (id) on delete set null,          -- a client in the app (optional)
  member_name   text not null check (length(btrim(member_name)) between 1 and 120),
  member_phone  text check (member_phone ~ '^[0-9+ -]{6,20}$'),
  title         text not null check (length(btrim(title)) between 1 and 120),
  sessions      integer check (sessions is null or sessions between 1 and 500),     -- null = time-based (เหมาเดือน)
  used          integer not null default 0 check (used >= 0),
  price_satang  bigint not null default 0 check (price_satang between 0 and 10000000000),
  starts_on     date not null,
  expires_on    date,
  status        text not null default 'active' check (status in ('active', 'finished', 'canceled')),
  note          text check (length(note) <= 300),
  renewed_from  uuid references public.own_packs (id) on delete set null,
  receipt_id    uuid references public.trainer_receipts (id) on delete set null,
  reminded_at   timestamptz,
  created_at    timestamptz not null default now(),
  check (sessions is null or used <= sessions),
  check (expires_on is null or expires_on >= starts_on),
  check (sessions is not null or expires_on is not null)
);
create index if not exists own_packs_trainer on public.own_packs (trainer_id, status, expires_on);
create index if not exists own_packs_client on public.own_packs (client_id) where client_id is not null;

create table if not exists public.own_pack_uses (
  id          uuid primary key default gen_random_uuid(),
  pack_id     uuid not null references public.own_packs (id) on delete cascade,
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  used_at     timestamptz not null default now(),
  note        text check (length(note) <= 200),
  signer_name text check (length(btrim(signer_name)) between 1 and 120),
  strokes     text check (length(strokes) between 20 and 40000 and strokes ~ '^([ML][0-9]{1,3} [0-9]{1,3})+$'),
  undone_at   timestamptz,
  check ((signer_name is null) = (strokes is null))
);
create index if not exists own_pack_uses_pack on public.own_pack_uses (pack_id, used_at desc);

alter table public.own_packs enable row level security;
alter table public.own_pack_uses enable row level security;
drop policy if exists "own packs: trainer or the client reads" on public.own_packs;
create policy "own packs: trainer or the client reads" on public.own_packs for select to authenticated
  using (trainer_id = (select auth.uid()) or client_id = (select auth.uid()));
drop policy if exists "own pack uses: trainer or the client reads" on public.own_pack_uses;
create policy "own pack uses: trainer or the client reads" on public.own_pack_uses for select to authenticated
  using (trainer_id = (select auth.uid()) or exists (select 1 from public.own_packs k where k.id = pack_id and k.client_id = (select auth.uid())));
revoke all on public.own_packs, public.own_pack_uses from anon, authenticated;
grant select on public.own_packs, public.own_pack_uses to authenticated;

-- a new member's package: with trainer_v2 on, the plan's roster limit counts members with an active package (a renewal
-- or a member already counted doesn't take a new place). Under the same lock as roster seats. Server only.
create or replace function public.add_own_pack(p_trainer uuid, p_row jsonb)
returns public.own_packs language plpgsql security definer set search_path = '' as $$
declare
  v public.trainer_saas_plan_versions; lim integer; used_n integer; k public.own_packs; name text := btrim(p_row->>'member_name');
  cid uuid := nullif(p_row->>'client_id', '')::uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_trainer::text || ':roster', 0));
  if public.feature_on('trainer_v2') and nullif(p_row->>'renewed_from', '') is null then
    v := public.trainer_plan(p_trainer);
    lim := v.roster_limit;
    if lim is not null and not exists (
         select 1 from public.own_packs o where o.trainer_id = p_trainer and o.status = 'active'
            and ((cid is not null and o.client_id = cid) or (cid is null and o.client_id is null and lower(o.member_name) = lower(name)))) then
      select count(*) into used_n from (
        select coalesce(o.client_id::text, lower(o.member_name)) from public.own_packs o
         where o.trainer_id = p_trainer and o.status = 'active' and (o.expires_on is null or o.expires_on >= (now() at time zone 'Asia/Bangkok')::date)
        union
        select s.client_id::text from public.trainer_client_seats s where s.trainer_id = p_trainer and s.kind = 'roster' and s.status = 'active'
      ) m;
      if used_n >= lim then raise exception 'quota_full:roster:%', lim; end if;
    end if;
  end if;
  insert into public.own_packs (trainer_id, client_id, member_name, member_phone, title, sessions, price_satang, starts_on, expires_on, note, renewed_from)
  values (p_trainer, cid, name, nullif(p_row->>'member_phone', ''), p_row->>'title', nullif(p_row->>'sessions', '')::integer,
          coalesce((p_row->>'price_satang')::bigint, 0), (p_row->>'starts_on')::date, nullif(p_row->>'expires_on', '')::date,
          nullif(p_row->>'note', ''), nullif(p_row->>'renewed_from', '')::uuid)
  returning * into k;
  return k;
end $$;

-- use one session (or check in on a time-based package), with the member's signature if they signed. One at a time
-- per package (row lock); refused when the package is used up, expired or not active. Server only.
create or replace function public.use_own_pack(p_pack uuid, p_trainer uuid, p_signer text, p_strokes text, p_note text)
returns public.own_pack_uses language plpgsql security definer set search_path = '' as $$
declare k public.own_packs; u public.own_pack_uses;
begin
  select * into k from public.own_packs where id = p_pack and trainer_id = p_trainer for update;
  if not found then raise exception 'no package'; end if;
  if k.status <> 'active' then raise exception 'package_not_active'; end if;
  if k.expires_on is not null and k.expires_on < (now() at time zone 'Asia/Bangkok')::date then raise exception 'package_expired'; end if;
  if k.sessions is not null and k.used >= k.sessions then raise exception 'package_used_up'; end if;
  insert into public.own_pack_uses (pack_id, trainer_id, note, signer_name, strokes) values (k.id, p_trainer, nullif(btrim(coalesce(p_note, '')), ''), nullif(btrim(coalesce(p_signer, '')), ''), nullif(p_strokes, ''))
  returning * into u;
  update public.own_packs set used = used + 1, status = case when sessions is not null and used + 1 >= sessions then 'finished' else status end where id = k.id;
  return u;
end $$;

-- undo a session used by mistake (same day only; the row stays, marked undone)
create or replace function public.undo_own_pack_use(p_use uuid, p_trainer uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.own_pack_uses;
begin
  select * into u from public.own_pack_uses where id = p_use and trainer_id = p_trainer and undone_at is null for update;
  if not found then raise exception 'no use'; end if;
  if (u.used_at at time zone 'Asia/Bangkok')::date <> (now() at time zone 'Asia/Bangkok')::date then raise exception 'undo_same_day_only'; end if;
  update public.own_pack_uses set undone_at = now() where id = u.id;
  update public.own_packs set used = greatest(0, used - 1), status = case when status = 'finished' then 'active' else status end where id = u.pack_id;
end $$;

revoke execute on function public.add_own_pack(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.use_own_pack(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.undo_own_pack_use(uuid, uuid) from public, anon, authenticated;
grant execute on function public.add_own_pack(uuid, jsonb), public.use_own_pack(uuid, uuid, text, text, text), public.undo_own_pack_use(uuid, uuid) to service_role;

-- ------------------------------------------------------------------ 2. launch prices (set by an admin)
alter table public.trainer_saas_plan_versions add column if not exists launch_monthly_satang bigint check (launch_monthly_satang >= 0);
alter table public.trainer_saas_plan_versions add column if not exists launch_annual_satang bigint check (launch_annual_satang >= 0);
alter table public.trainer_saas_plan_versions add column if not exists launch_ends_on date;
alter table public.trainer_saas_plan_versions add column if not exists launch_locked boolean not null default false;  -- keep the launch price while renewing
alter table public.trainer_saas_subscriptions add column if not exists locked_price_satang bigint check (locked_price_satang > 0);
alter table public.trainer_saas_invoices add column if not exists list_price_satang bigint check (list_price_satang > 0);
alter table public.trainer_saas_plan_versions add column if not exists launch_limit integer check (launch_limit > 0);  -- first N trainers (ผู้ก่อตั้ง)

-- the launch decided by คุณ Max (5 ธ.ค. 2569): ผู้ก่อตั้ง 300 คนแรก, yearly COACH 990 / PRO 1,990 for the first year only
-- (renewals at the list price). Only where nothing was set yet; an admin changes it at หลังบ้าน → สมาชิกเทรนเนอร์ V2.
update public.trainer_saas_plan_versions set launch_annual_satang = 99000, launch_limit = 300, launch_locked = false
 where plan_key = 'coach' and version = 1 and launch_annual_satang is null;
update public.trainer_saas_plan_versions set launch_annual_satang = 199000, launch_limit = 300, launch_locked = false
 where plan_key = 'pro' and version = 1 and launch_annual_satang is null;

-- how many launch places each plan version has used (a canceled order gives its place back)
create or replace function public.saas_launch_used(p_plan_version uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.trainer_saas_subscriptions s
   where s.plan_version_id = p_plan_version and s.founding and s.status <> 'canceled';
$$;

-- one order for a plan, decided in the database under a lock per plan (two trainers can't both take the last launch
-- place): the latest APPROVED version only; a waiting order is returned instead of a second one; a running plan is
-- renewed at the list price (or the locked launch price); the launch price only for a first purchase, while places and
-- the date last. Returns the invoice to pay (by transfer). Server only.
create or replace function public.create_saas_order(p_trainer uuid, p_plan_key text, p_term text)
returns public.trainer_saas_invoices language plpgsql security definer set search_path = '' as $$
declare
  v public.trainer_saas_plan_versions; sub public.trainer_saas_subscriptions; inv public.trainer_saas_invoices;
  list_price bigint; launch_price bigint; price bigint; first_time boolean; eligible boolean := false;
begin
  if p_plan_key not in ('coach', 'pro') or p_term not in ('month', 'year') then raise exception 'bad plan'; end if;
  select * into v from public.trainer_saas_plan_versions where plan_key = p_plan_key and status = 'approved' order by version desc limit 1;
  if not found then raise exception 'plan_not_approved'; end if;
  perform pg_advisory_xact_lock(hashtextextended('saas_launch:' || v.id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('saas_order:' || p_trainer::text, 0));
  select * into sub from public.trainer_saas_subscriptions where trainer_id = p_trainer and status in ('pending', 'active') order by created_at desc limit 1;
  if found and sub.status = 'pending' then
    select * into inv from public.trainer_saas_invoices where subscription_id = sub.id and status = 'pending' order by created_at desc limit 1;
    if found then return inv; end if;
    update public.trainer_saas_subscriptions set status = 'canceled' where id = sub.id;
    sub := null;
  end if;
  list_price := case when p_term = 'year' then v.annual_satang else v.monthly_satang end;
  if sub.id is not null then
    if (select x.plan_key from public.trainer_saas_plan_versions x where x.id = sub.plan_version_id) <> p_plan_key or sub.term <> p_term then
      raise exception 'change_mid_term';
    end if;
    select * into inv from public.trainer_saas_invoices where subscription_id = sub.id and status = 'pending' order by created_at desc limit 1;
    if found then return inv; end if;
    price := coalesce(sub.locked_price_satang, list_price);
    insert into public.trainer_saas_invoices (trainer_id, subscription_id, plan_version_id, term, amount_satang, list_price_satang, provider)
    values (p_trainer, sub.id, v.id, p_term, price, list_price, 'transfer') returning * into inv;
    return inv;
  end if;
  first_time := not exists (select 1 from public.trainer_saas_invoices i where i.trainer_id = p_trainer and i.status in ('paid', 'refunded'));
  launch_price := case when p_term = 'year' then v.launch_annual_satang else v.launch_monthly_satang end;
  eligible := first_time and launch_price is not null and launch_price > 0
    and (v.launch_ends_on is null or v.launch_ends_on >= (now() at time zone 'Asia/Bangkok')::date)
    and (v.launch_limit is null or public.saas_launch_used(v.id) < v.launch_limit);
  price := case when eligible then launch_price else list_price end;
  insert into public.trainer_saas_subscriptions (trainer_id, plan_version_id, term, founding, locked_price_satang)
  values (p_trainer, v.id, p_term, eligible, case when eligible and v.launch_locked then launch_price end) returning * into sub;
  insert into public.trainer_saas_invoices (trainer_id, subscription_id, plan_version_id, term, amount_satang, list_price_satang, provider)
  values (p_trainer, sub.id, v.id, p_term, price, list_price, 'transfer') returning * into inv;
  return inv;
end $$;
revoke execute on function public.saas_launch_used(uuid) from public, anon, authenticated;
grant execute on function public.saas_launch_used(uuid) to service_role;
revoke execute on function public.create_saas_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_saas_order(uuid, text, text) to service_role;

-- ------------------------------------------------------------------ 3. a client asks their trainer for a receipt / tax invoice
-- the client fills in their own buyer details; the trainer issues it (6.67 receipts) or says why not. Server writes only.
create table if not exists public.receipt_requests (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.profiles (id) on delete cascade,
  trainer_id    uuid not null references public.profiles (id) on delete cascade,
  doc_type      text not null check (doc_type in ('receipt', 'tax_invoice')),
  buyer_name    text not null check (length(btrim(buyer_name)) between 1 and 160),
  buyer_address text check (length(buyer_address) <= 400),
  buyer_tax_id  text check (buyer_tax_id ~ '^[0-9]{13}$'),
  buyer_branch  text check (length(buyer_branch) <= 40),
  what          text not null check (length(btrim(what)) between 1 and 200),
  amount_satang bigint check (amount_satang > 0 and amount_satang <= 10000000000),
  status        text not null default 'pending' check (status in ('pending', 'done', 'declined')),
  reason        text check (length(reason) <= 200),
  receipt_id    uuid references public.trainer_receipts (id) on delete set null,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  check (doc_type <> 'tax_invoice' or (buyer_tax_id is not null and buyer_address is not null)),
  check ((status = 'done') = (receipt_id is not null) or status <> 'done')
);
create index if not exists receipt_requests_trainer on public.receipt_requests (trainer_id, status, created_at desc);
create index if not exists receipt_requests_client on public.receipt_requests (client_id, created_at desc);
alter table public.receipt_requests enable row level security;
drop policy if exists "receipt requests: parties read" on public.receipt_requests;
create policy "receipt requests: parties read" on public.receipt_requests for select to authenticated
  using (client_id = (select auth.uid()) or trainer_id = (select auth.uid()));
revoke all on public.receipt_requests from anon, authenticated;
grant select on public.receipt_requests to authenticated;
