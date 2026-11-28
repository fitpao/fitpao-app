-- =====================================================================
-- Phase A: keep clients renewing + trainer money
--   body_logs            สัดส่วนร่างกาย (ลูกค้าบันทึก โค้ชอ่าน)
--   progress_reports     สรุปความคืบหน้ารายเดือน (โค้ชส่ง ลูกค้าอ่าน)
--   messages             แนบการ์ดสรุป / ปุ่มต่ออายุในแชท
--   subscriptions        renewal_nudged_at + RPC nudge_renewal()
--   payments             ส่วนแบ่งเทรนเนอร์ (ล็อกค่าธรรมเนียมตอนจ่ายสำเร็จ)
--   trainer_bank_accounts / payouts   ยอดเงินและการถอน (ผ่าน RPC เท่านั้น)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) BODY METRICS
-- ---------------------------------------------------------------------
create table public.body_logs (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.profiles (id) on delete cascade,
  log_date     date not null,
  weight_kg    numeric(5, 2) not null check (weight_kg between 25 and 300),
  body_fat_pct numeric(4, 1) check (body_fat_pct between 2 and 70),
  muscle_kg    numeric(5, 2) check (muscle_kg between 5 and 100),
  waist_cm     numeric(5, 1) check (waist_cm between 10 and 250),
  hip_cm       numeric(5, 1) check (hip_cm between 10 and 250),
  chest_cm     numeric(5, 1) check (chest_cm between 10 and 250),
  arm_cm       numeric(5, 1) check (arm_cm between 10 and 250),
  thigh_cm     numeric(5, 1) check (thigh_cm between 10 and 250),
  note         text check (length(note) <= 1000),
  photo_path   text,                         -- body-photos/{client_id}/...
  created_at   timestamptz not null default now()
);
create index body_logs_client_date_idx on public.body_logs (client_id, log_date desc);

-- no readings from the future (1 day of slack for time zones)
create or replace function public.body_logs_no_future()
returns trigger language plpgsql as $$
begin
  if new.log_date > (now() at time zone 'Asia/Bangkok')::date + 1 or new.log_date < date '2000-01-01' then
    raise exception 'วันที่วัดต้องไม่เกินวันนี้';
  end if;
  return new;
end $$;
create trigger body_logs_date before insert or update on public.body_logs
  for each row execute function public.body_logs_no_future();

alter table public.body_logs enable row level security;
create policy "body_logs: client manages own" on public.body_logs
  for all to authenticated
  using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));
create policy "body_logs: trainer reads" on public.body_logs
  for select to authenticated using (public.is_trainer_of(client_id));

-- ---------------------------------------------------------------------
-- 2) MONTHLY PROGRESS REPORTS
--    numbers are frozen in `stats` when the coach sends, so the report reads the same later
-- ---------------------------------------------------------------------
create table public.progress_reports (
  id           uuid primary key default gen_random_uuid(),
  trainer_id   uuid not null references public.profiles (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  period_start date not null,
  period_end   date not null,
  month_no     int not null check (month_no between 1 and 600),
  stats        jsonb not null default '{}'::jsonb check (pg_column_size(stats) <= 16384),
  note         text not null default '' check (length(note) <= 1500),
  next_goals   text[] not null default '{}' check (cardinality(next_goals) <= 5 and length(array_to_string(next_goals, '')) <= 600),
  renew_invite boolean not null default false,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  check (period_end >= period_start),
  check (length(trim(note)) > 0 or cardinality(next_goals) > 0)
);
create index progress_reports_client_idx on public.progress_reports (client_id, created_at desc);

alter table public.progress_reports enable row level security;
create policy "reports: trainer sends to own client" on public.progress_reports
  for insert to authenticated
  with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));
create policy "reports: trainer reads own clients" on public.progress_reports
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "reports: client reads own" on public.progress_reports
  for select to authenticated using (client_id = (select auth.uid()));
create policy "reports: client marks read" on public.progress_reports
  for update to authenticated
  using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));
revoke update on public.progress_reports from authenticated;
grant update (read_at) on public.progress_reports to authenticated;

-- ---------------------------------------------------------------------
-- 3) CHAT ATTACHMENTS: report card / renew button
--    only the coach of that thread can attach them, and only their own client's report
-- ---------------------------------------------------------------------
alter table public.messages
  add column report_id    uuid references public.progress_reports (id) on delete set null,
  add column renew_invite boolean not null default false;

create or replace function public.is_trainer_in_thread(p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coaching_relationships r where r.id = p_relationship and r.trainer_id = auth.uid());
$$;
create or replace function public.report_in_thread(p_report uuid, p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.progress_reports p
    join public.coaching_relationships r on r.id = p_relationship
    where p.id = p_report and p.client_id = r.client_id and p.trainer_id = r.trainer_id and r.trainer_id = auth.uid()
  );
$$;

drop policy "messages: members send" on public.messages;
create policy "messages: members send" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.is_relationship_member(relationship_id)
    and (report_id is null or public.report_in_thread(report_id, relationship_id))
    and (not renew_invite or public.is_trainer_in_thread(relationship_id))
  );

-- ---------------------------------------------------------------------
-- 4) RENEWAL NUDGE: the coach invites a client to renew (quiet for 20 h after)
-- ---------------------------------------------------------------------
alter table public.subscriptions add column renewal_nudged_at timestamptz;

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
  where client_id = p_client and status = 'active'
    and current_period_end = (select max(current_period_end) from public.subscriptions where client_id = p_client and status = 'active');
  return now();
end $$;

-- ---------------------------------------------------------------------
-- 5) TRAINER SHARE OF EACH PAYMENT
--    filled by the server (applyPaymentEvent) when a payment succeeds:
--    the coach's rank at that moment fixes the platform fee and when the money can be withdrawn
-- ---------------------------------------------------------------------
alter table public.payments
  add column trainer_id uuid references public.profiles (id) on delete set null,
  add column fee_pct    numeric(4, 1) check (fee_pct between 0 and 100),
  add column hold_days  int check (hold_days between 0 and 60);
create index payments_trainer_idx on public.payments (trainer_id, paid_at desc) where status = 'succeeded';

create policy "payments: trainer reads own earnings" on public.payments
  for select to authenticated using (trainer_id = (select auth.uid()));

-- gateway payloads and references stay server-side (they can hold customer details)
revoke select on public.payments from anon, authenticated;
grant select (id, subscription_id, client_id, amount_satang, currency, provider, status, paid_at, created_at, trainer_id, fee_pct, hold_days)
  on public.payments to authenticated;

-- ---------------------------------------------------------------------
-- 6) BANK ACCOUNTS + PAYOUTS
--    the full account number lives with the payout provider (Omise recipient / Stripe connected account);
--    the app keeps only the last 4 digits. Rows are written by the server with the secret key.
-- ---------------------------------------------------------------------
create table public.trainer_bank_accounts (
  trainer_id            uuid primary key references public.profiles (id) on delete cascade,
  bank_code             text not null check (bank_code in ('kbank', 'scb', 'bbl', 'ktb', 'bay', 'ttb', 'gsb', 'uob')),
  account_last4         text not null check (account_last4 ~ '^[0-9]{4}$'),
  holder_name           text not null check (length(trim(holder_name)) between 2 and 80),
  provider_recipient_id text,
  updated_at            timestamptz not null default now()
);
create trigger trainer_bank_accounts_updated_at before update on public.trainer_bank_accounts
  for each row execute function public.set_updated_at();

create type public.payout_status as enum ('processing', 'paid', 'failed');
create table public.payouts (
  id             uuid primary key default gen_random_uuid(),
  trainer_id     uuid not null references public.profiles (id) on delete cascade,
  amount_satang  int not null check (amount_satang >= 30000),     -- ขั้นต่ำ 300 บาท
  bank_code      text not null,
  account_last4  text not null,
  status         public.payout_status not null default 'processing',
  provider_ref   text,
  failure_reason text,
  requested_at   timestamptz not null default now(),
  paid_at        timestamptz
);
create index payouts_trainer_idx on public.payouts (trainer_id, requested_at desc);

alter table public.trainer_bank_accounts enable row level security;
alter table public.payouts enable row level security;
create policy "bank: trainer reads own" on public.trainer_bank_accounts
  for select to authenticated using (trainer_id = (select auth.uid()));
create policy "payouts: trainer reads own" on public.payouts
  for select to authenticated using (trainer_id = (select auth.uid()));
revoke insert, update, delete on public.trainer_bank_accounts, public.payouts from anon, authenticated;
revoke select on public.trainer_bank_accounts from anon, authenticated;
grant select (trainer_id, bank_code, account_last4, holder_name, updated_at) on public.trainer_bank_accounts to authenticated;

-- money a trainer has earned (after the fee) and what is already withdrawn; satang
create or replace function public.trainer_balance(p_trainer uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select p.amount_satang - round(p.amount_satang * coalesce(p.fee_pct, 20) / 100.0)::bigint as net,
           p.paid_at + make_interval(days => coalesce(p.hold_days, 7)) <= now() as cleared
    from public.payments p
    where p.trainer_id = p_trainer and p.status = 'succeeded' and p.paid_at is not null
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

create or replace function public.my_balance()
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  select * from public.trainer_balance(auth.uid());
$$;

-- one withdrawal request at a time per trainer, never more than the cleared balance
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
  insert into public.payouts (trainer_id, amount_satang, bank_code, account_last4)
  values (auth.uid(), p_amount, v_bank.bank_code, v_bank.account_last4)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 7) STORAGE: body-photos/{client_id}/... (private, images only)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('body-photos', 'body-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

drop policy "media: client uploads to own folder" on storage.objects;
drop policy "media: client and trainer read" on storage.objects;
drop policy "media: client deletes own" on storage.objects;
create policy "media: client uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "media: client and trainer read" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos')
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_trainer_of(public.try_uuid((storage.foldername(name))[1]))
    )
  );
create policy "media: client deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
