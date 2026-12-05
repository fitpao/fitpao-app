-- =====================================================================
-- Paying by bank transfer or QR (README 6.63), the first way to pay; the Beam gateway comes in a later phase.
--   transfer_account  the one account people transfer to (bank, number, name, QR picture); the admin edits it at
--                     หลังบ้าน → รับโอนเงิน. Everyone signed in reads it (it is shown on the page to pay).
--   transfer_slips    a slip sent for one pending purchase (a coaching package, a gym pass, a pack at the gym or an ad);
--                     the admin approves it (the purchase becomes paid, as a gateway's webhook did) or sends it back.
--   pay-slips         private bucket: pay-slips/{user_id}/… the payer uploads and reads their own; the admin reads
--                     with the server key.
--   pay-info          public bucket for the QR picture; only an admin uploads or removes.
-- Written by the server only (after it checks who is asking). Run after 20261217000000_home_groups.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.transfer_account (
  id           smallint primary key default 1 check (id = 1),
  bank         text not null check (length(btrim(bank)) between 2 and 80),
  account_no   text not null check (account_no ~ '^[0-9]{10,15}$'),
  account_name text not null check (length(btrim(account_name)) between 2 and 120),
  -- a picture of the account's QR (Thai QR / PromptPay): a path in pay-info, or a file of the app (/pay/…); null = no QR
  qr_path      text check (qr_path is null or (length(qr_path) <= 300 and qr_path !~ '\.\.')),
  -- what that QR says (Thai QR); the app makes a QR with the amount of each purchase from it (null = the picture only)
  qr_payload   text check (qr_payload is null or (length(qr_payload) between 20 and 512 and qr_payload ~ '^000201[0-9A-Za-z .:/_-]+$')),
  updated_at   timestamptz not null default now(),
  updated_by   uuid references public.profiles (id) on delete set null
);
-- the account the owner gave for the first phase (29 พ.ย. 2569); change it at หลังบ้าน → รับโอนเงิน
insert into public.transfer_account (id, bank, account_no, account_name, qr_path, qr_payload)
values (1, 'ธนาคารกสิกรไทย', '0078484268', 'นาย อัคคณัฏฐ์ อินทรพรอุดม', '/pay/transfer-qr.png',
        '00020101021129390016A000000677010111031500499900299435753037645802TH63040D41')
on conflict (id) do nothing;

alter table public.transfer_account enable row level security;
drop policy if exists "transfer account: signed-in users read" on public.transfer_account;
create policy "transfer account: signed-in users read" on public.transfer_account for select to authenticated using (true);
revoke all on public.transfer_account from anon, authenticated;
grant select on public.transfer_account to authenticated;

create table if not exists public.transfer_slips (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('payment', 'gym_order', 'session_pack', 'ad')),
  target_id     uuid not null,
  payer_id      uuid not null references public.profiles (id) on delete cascade,
  amount_satang integer not null check (amount_satang > 0),
  slip_path     text not null check (length(slip_path) between 3 and 300),
  slip_sha256   text check (slip_sha256 is null or slip_sha256 ~ '^[0-9a-f]{64}$'),
  transferred_at timestamptz,
  note          text check (length(note) <= 300),
  status        text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'replaced', 'canceled')),
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  reject_reason text check (length(reject_reason) <= 300),
  created_at    timestamptz not null default now()
);
-- one slip waiting per purchase (a new one replaces it)
create unique index if not exists transfer_slips_one_waiting on public.transfer_slips (kind, target_id) where status = 'submitted';
create index if not exists transfer_slips_waiting on public.transfer_slips (created_at) where status = 'submitted';
create index if not exists transfer_slips_target on public.transfer_slips (target_id);
create index if not exists transfer_slips_payer on public.transfer_slips (payer_id, created_at desc);
-- the same picture sent twice (for two purchases) is shown to the admin
create index if not exists transfer_slips_sha on public.transfer_slips (slip_sha256) where slip_sha256 is not null;

alter table public.transfer_slips enable row level security;
drop policy if exists "transfer slips: payer reads own" on public.transfer_slips;
create policy "transfer slips: payer reads own" on public.transfer_slips for select to authenticated
  using (payer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.transfer_slips from anon, authenticated;
grant select on public.transfer_slips to authenticated;

-- slips: private, pictures only, 10 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('pay-slips', 'pay-slips', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
drop policy if exists "pay-slips: upload to own folder" on storage.objects;
create policy "pay-slips: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'pay-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "pay-slips: read own" on storage.objects;
create policy "pay-slips: read own" on storage.objects for select to authenticated
  using (bucket_id = 'pay-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "pay-slips: delete own" on storage.objects;
create policy "pay-slips: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'pay-slips' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- the QR picture: public to read (it is on the page to pay), only an admin writes, 2 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('pay-info', 'pay-info', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "pay-info: admin uploads" on storage.objects;
create policy "pay-info: admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'pay-info' and public.my_role() = 'admin');
drop policy if exists "pay-info: admin removes" on storage.objects;
create policy "pay-info: admin removes" on storage.objects for delete to authenticated
  using (bucket_id = 'pay-info' and public.my_role() = 'admin');
