-- =====================================================================
-- Phase 2–3, step 3: เทรนเนอร์ที่ยิม (onsite training)
--   onsite_profiles  the trainer's onsite card (headline, specialties), own price (Gold up), the admin's special
--                    price, listed, and the identity check (ID card + selfie in kyc-docs, checked by the admin)
--   trainer_slots    gyms the trainer teaches at and the weekly hours at each (Bangkok wall-clock minutes)
--   session_offers   a pack the trainer offers (link/QR); the client pays it in the app
--   session_packs    a paid pack = its own payment (like gym_orders): the trainer's part + the gym's entry fee per
--                    session; fees and holds are locked when paid; unused sessions can be refunded by the admin
--   onsite_sessions  60-minute appointments; QR check-in by the client; absences, disputes and the admin's decision
--   trainer_balance / gym_balance now include onsite packs (no holding until sessions happen: hold by rank)
--   book_session()   the atomic part of booking (what's left, overlaps), for the server only
-- Run after 20261117000000_gym_partner.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- onsite profile + identity check
create table if not exists public.onsite_profiles (
  trainer_id    uuid primary key references public.profiles (id) on delete cascade,
  headline      text check (length(headline) <= 120),
  about         text check (length(about) <= 1000),
  specialties   text[] not null default '{}' check (cardinality(specialties) <= 8),
  listed        boolean not null default false,
  own_rate      int check (own_rate between 100 and 10000000),
  own_trial     int check (own_trial between 0 and 10000000),
  admin_rate    int check (admin_rate between 100 and 10000000),
  admin_trial   int check (admin_trial between 0 and 10000000),
  admin_note    text check (length(admin_note) <= 300),
  -- identity: none → pending (files uploaded) → verified | rejected (the admin looks; every look is audited)
  id_status     text not null default 'none' check (id_status in ('none', 'pending', 'verified', 'rejected')),
  id_legal_name text check (length(trim(id_legal_name)) between 2 and 120),
  id_files      text[] not null default '{}' check (cardinality(id_files) <= 4),
  id_note       text check (length(id_note) <= 300),
  id_checked_at timestamptz,
  id_checked_by uuid references public.profiles (id) on delete set null,
  updated_at    timestamptz not null default now(),
  check ((own_rate is null) = (own_trial is null)),
  check ((admin_rate is null) = (admin_trial is null))
);
drop trigger if exists onsite_profiles_updated_at on public.onsite_profiles;
create trigger onsite_profiles_updated_at before update on public.onsite_profiles for each row execute function public.set_updated_at();
alter table public.onsite_profiles enable row level security;
drop policy if exists "onsite profile: trainer reads own" on public.onsite_profiles;
create policy "onsite profile: trainer reads own" on public.onsite_profiles for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.onsite_profiles from anon, authenticated;
grant select (trainer_id, headline, about, specialties, listed, own_rate, own_trial, admin_rate, admin_trial, id_status, id_legal_name, id_note, id_checked_at, updated_at)
  on public.onsite_profiles to authenticated;

-- ID card and selfie: kyc-docs/{trainer_id}/… private; the trainer uploads and reads their own, the admin reads with the server key
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('kyc-docs', 'kyc-docs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
drop policy if exists "kyc: trainer uploads own" on storage.objects;
create policy "kyc: trainer uploads own" on storage.objects for insert to authenticated
  with check (bucket_id = 'kyc-docs' and public.my_role() = 'trainer' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "kyc: trainer reads own" on storage.objects;
create policy "kyc: trainer reads own" on storage.objects for select to authenticated
  using (bucket_id = 'kyc-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "kyc: trainer deletes own" on storage.objects;
create policy "kyc: trainer deletes own" on storage.objects for delete to authenticated
  using (bucket_id = 'kyc-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- where and when
create table if not exists public.trainer_slots (
  id         uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  dow        int not null check (dow between 1 and 7),
  start_min  int not null check (start_min between 0 and 1410 and start_min % 30 = 0),
  end_min    int not null check (end_min between 60 and 1440 and end_min % 30 = 0),
  check (end_min - start_min >= 60)
);
create index if not exists trainer_slots_trainer_idx on public.trainer_slots (trainer_id, gym_id, dow);
alter table public.trainer_slots enable row level security;
drop policy if exists "slots: trainer reads own" on public.trainer_slots;
create policy "slots: trainer reads own" on public.trainer_slots for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.trainer_slots from anon, authenticated;
grant select on public.trainer_slots to authenticated;

-- ---------------------------------------------------------------- offers and packs
create table if not exists public.session_offers (
  id          uuid primary key default gen_random_uuid(),
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  gym_id      uuid not null references public.gyms (id) on delete cascade,
  sessions    int not null check (sessions in (1, 10, 20)),
  client_id   uuid references public.profiles (id) on delete cascade,     -- null = anyone with the link
  note        text check (length(note) <= 200),
  expires_at  timestamptz not null,
  closed_at   timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists session_offers_trainer_idx on public.session_offers (trainer_id, created_at desc);
alter table public.session_offers enable row level security;
drop policy if exists "offers: trainer reads own" on public.session_offers;
create policy "offers: trainer reads own" on public.session_offers for select to authenticated using (trainer_id = (select auth.uid()));
drop policy if exists "offers: client reads theirs" on public.session_offers;
create policy "offers: client reads theirs" on public.session_offers for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.session_offers from anon, authenticated;
grant select on public.session_offers to authenticated;

create table if not exists public.session_packs (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.profiles (id) on delete cascade,
  trainer_id        uuid not null references public.profiles (id) on delete restrict,
  gym_id            uuid not null references public.gyms (id) on delete restrict,
  offer_id          uuid references public.session_offers (id) on delete set null,
  kind              text not null check (kind in ('trial', 'pack')),
  sessions          int not null check (sessions in (1, 10, 20)),
  price_satang      int not null check (price_satang between 0 and 10000000),          -- the trainer's part
  venue_fee_satang  int not null default 0 check (venue_fee_satang between 0 and 1000000), -- the gym's, per session
  total_satang      int not null check (total_satang between 100 and 20000000),
  fee_pct           numeric(4, 1) check (fee_pct between 0 and 50),
  hold_days         int check (hold_days between 0 and 30),
  gym_fee_pct       numeric(4, 1) check (gym_fee_pct between 0 and 50),
  gym_hold_days     int check (gym_hold_days between 0 and 30),
  status            text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'canceled')),
  refunded_sessions int not null default 0 check (refunded_sessions >= 0),
  provider          text not null,
  provider_ref      text,
  currency          text not null default 'THB',
  raw_event         jsonb,
  paid_at           timestamptz,
  expires_on        date,
  created_at        timestamptz not null default now(),
  check (total_satang = price_satang + venue_fee_satang * sessions),
  check (refunded_sessions <= sessions),
  check ((status = 'paid') = (paid_at is not null and fee_pct is not null and hold_days is not null and gym_fee_pct is not null and gym_hold_days is not null and expires_on is not null))
);
create index if not exists session_packs_client_idx on public.session_packs (client_id, created_at desc);
create index if not exists session_packs_trainer_idx on public.session_packs (trainer_id, paid_at desc);
create index if not exists session_packs_gym_idx on public.session_packs (gym_id, paid_at desc) where venue_fee_satang > 0;
create unique index if not exists session_packs_provider_ref_idx on public.session_packs (provider, provider_ref) where provider_ref is not null;
alter table public.session_packs enable row level security;
drop policy if exists "packs: client reads own" on public.session_packs;
create policy "packs: client reads own" on public.session_packs for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "packs: trainer reads own paid" on public.session_packs;
create policy "packs: trainer reads own paid" on public.session_packs for select to authenticated using (trainer_id = (select auth.uid()) and status = 'paid');
revoke all on public.session_packs from anon, authenticated;
grant select (id, client_id, trainer_id, gym_id, offer_id, kind, sessions, price_satang, venue_fee_satang, total_satang, fee_pct, hold_days, status, refunded_sessions, paid_at, expires_on, created_at)
  on public.session_packs to authenticated;

-- ---------------------------------------------------------------- sessions
create table if not exists public.onsite_sessions (
  id              uuid primary key default gen_random_uuid(),
  pack_id         uuid not null references public.session_packs (id) on delete cascade,
  client_id       uuid not null references public.profiles (id) on delete cascade,
  trainer_id      uuid not null references public.profiles (id) on delete cascade,
  gym_id          uuid not null references public.gyms (id) on delete restrict,
  starts_at       timestamptz not null,
  status          text not null default 'booked' check (status in ('booked', 'done', 'canceled', 'late_cancel', 'no_show_client', 'no_show_trainer')),
  booked_by       uuid references public.profiles (id) on delete set null,
  canceled_by     uuid references public.profiles (id) on delete set null,
  canceled_at     timestamptz,
  trainer_late    boolean not null default false,       -- the trainer canceled under 12 h (for the admin's quality view)
  -- the QR the trainer shows; the client's app opens /onsite/checkin/{code}. Server only: nobody reads it from the browser
  checkin_code    text unique check (checkin_code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  checkin_expires timestamptz,
  checked_in_at   timestamptz,
  reported_at     timestamptz,                          -- when an absence was reported (the other side has 24 h)
  disputed_at     timestamptz,
  dispute_note    text check (length(dispute_note) <= 500),
  resolved_at     timestamptz,
  resolved_by     uuid references public.profiles (id) on delete set null,
  resolution_note text check (length(resolution_note) <= 500),
  trainer_note    text check (length(trainer_note) <= 1000),
  created_at      timestamptz not null default now()
);
create index if not exists onsite_sessions_trainer_idx on public.onsite_sessions (trainer_id, starts_at);
create index if not exists onsite_sessions_client_idx on public.onsite_sessions (client_id, starts_at);
create index if not exists onsite_sessions_pack_idx on public.onsite_sessions (pack_id);
create index if not exists onsite_sessions_disputes_idx on public.onsite_sessions (disputed_at) where disputed_at is not null and resolved_at is null;
alter table public.onsite_sessions enable row level security;
drop policy if exists "sessions: client reads own" on public.onsite_sessions;
create policy "sessions: client reads own" on public.onsite_sessions for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "sessions: trainer reads own" on public.onsite_sessions;
create policy "sessions: trainer reads own" on public.onsite_sessions for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.onsite_sessions from anon, authenticated;
grant select (id, pack_id, client_id, trainer_id, gym_id, starts_at, status, canceled_at, trainer_late, checked_in_at, reported_at, disputed_at, dispute_note, resolved_at, resolution_note, trainer_note, created_at)
  on public.onsite_sessions to authenticated;

-- the atomic part of booking: one booking at a time per trainer, never past what's left, never overlapping
-- the trainer's or the client's other sessions. The server checks hours, gym access and the rules first.
create or replace function public.book_session(p_pack uuid, p_start timestamptz, p_by uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k    public.session_packs;
  used int;
  v_id uuid;
begin
  select * into k from public.session_packs where id = p_pack for update;
  if not found or k.status <> 'paid' then raise exception 'แพ็กนี้ใช้จองไม่ได้'; end if;
  perform pg_advisory_xact_lock(hashtext('onsite:' || k.trainer_id::text));
  perform pg_advisory_xact_lock(hashtext('onsite:' || k.client_id::text));
  select count(*) into used from public.onsite_sessions
   where pack_id = p_pack and status in ('booked', 'done', 'late_cancel', 'no_show_client');
  if used >= k.sessions - k.refunded_sessions then raise exception 'ใช้ครบทุกครั้งแล้ว'; end if;
  if exists (select 1 from public.onsite_sessions s where s.status in ('booked', 'done')
             and (s.trainer_id = k.trainer_id or s.client_id = k.client_id)
             and s.starts_at > p_start - interval '60 minutes' and s.starts_at < p_start + interval '60 minutes') then
    raise exception 'ช่วงเวลานี้มีนัดอื่นแล้ว';
  end if;
  insert into public.onsite_sessions (pack_id, client_id, trainer_id, gym_id, starts_at, booked_by)
  values (k.id, k.client_id, k.trainer_id, k.gym_id, p_start, p_by)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.book_session(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.book_session(uuid, timestamptz, uuid) to service_role;

-- ---------------------------------------------------------------- money: onsite packs join the wallets
-- trainer: coaching payments (as before) + the trainer's part of each paid pack, less refunded sessions; hold by rank
create or replace function public.trainer_balance(p_trainer uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select p.amount_satang - round(p.amount_satang * coalesce(p.fee_pct, 20) / 100.0)::bigint as net,
           p.paid_at + make_interval(days => coalesce(p.hold_days, 7)) <= now() as cleared
    from public.payments p
    where p.trainer_id = p_trainer and p.status = 'succeeded' and p.paid_at is not null
    union all
    select x.part - round(x.part * x.fee_pct / 100.0)::bigint,
           x.paid_at + make_interval(days => x.hold_days) <= now()
    from (
      select k.price_satang - round(k.price_satang * k.refunded_sessions / k.sessions::numeric)::bigint as part, k.fee_pct, k.hold_days, k.paid_at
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

-- gym: what it sells in the app + the entry fee of each trainer session there (less refunded sessions)
create or replace function public.gym_balance(p_gym uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select o.price_satang - round(o.price_satang * o.fee_pct / 100.0)::bigint as net,
           o.paid_at + make_interval(days => o.hold_days) <= now() as cleared
    from public.gym_orders o
    where o.gym_id = p_gym and o.status = 'paid'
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

grant select, insert, update, delete on public.onsite_profiles, public.trainer_slots, public.session_offers, public.session_packs, public.onsite_sessions to service_role;
