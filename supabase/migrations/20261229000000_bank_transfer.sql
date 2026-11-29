-- 6.64 — Pay by bank transfer / PromptPay QR (PAYMENT_PROVIDER=transfer) until Beam is switched on.
-- The buyer transfers to the company account shown on the pay page and sends the slip; an admin checks the
-- account and confirms, which runs the same activation as a gateway webhook (applyPaymentEvent).
-- Safe to run more than once.

-- slips: payment-slips/{payer_id}/… private; the payer uploads and reads their own, the admin reads with the server key
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('payment-slips', 'payment-slips', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "payment slips: upload own" on storage.objects;
create policy "payment slips: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "payment slips: read own" on storage.objects;
create policy "payment slips: read own" on storage.objects for select to authenticated
  using (bucket_id = 'payment-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "payment slips: delete own" on storage.objects;
create policy "payment slips: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'payment-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- one report per order: what the buyer says they paid, and what the admin found
create table if not exists public.transfer_reports (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('payment', 'gym', 'pack', 'ad')), -- payments | gym_orders | session_packs | ads
  ref_id        uuid not null,
  payer_id      uuid not null references public.profiles (id) on delete cascade,
  amount_satang int  not null check (amount_satang >= 0),
  slip_path     text check (slip_path is null or length(slip_path) <= 300),
  note          text check (note is null or length(note) <= 300),
  status        text not null default 'waiting' check (status in ('waiting', 'confirmed', 'rejected')),
  review_note   text check (review_note is null or length(review_note) <= 300),
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (kind, ref_id)
);
create index if not exists transfer_reports_status_idx on public.transfer_reports (status, created_at desc);
create index if not exists transfer_reports_payer_idx on public.transfer_reports (payer_id, created_at desc);

-- the payer sees their own reports; every write goes through the server (secret key)
alter table public.transfer_reports enable row level security;
drop policy if exists "transfer reports: read own" on public.transfer_reports;
create policy "transfer reports: read own" on public.transfer_reports for select to authenticated
  using (payer_id = (select auth.uid()));
revoke all on public.transfer_reports from anon, authenticated;
grant select on public.transfer_reports to authenticated;
grant select, insert, update, delete on public.transfer_reports to service_role;
