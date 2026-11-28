-- =====================================================================
-- A gym's payout account waits for the admin (README 6.53), the same as a trainer's: the gym owner sends the bank,
-- the last 4 digits, the account name and a picture of the bank book page; the admin compares them and approves or
-- turns it down. Until then withdrawals keep going to the account already approved (gym_bank_accounts).
-- Written by the server only (secret key) after its own checks; the gym's owners read their gym's requests.
-- The bank book picture goes to the private kyc-docs bucket, in the owner's own folder.
-- Run after 20261212000000_ai_images.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.gym_bank_requests (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms (id) on delete cascade,
  bank_code      text not null check (bank_code in ('kbank', 'scb', 'bbl', 'ktb', 'bay', 'ttb', 'gsb', 'uob')),
  account_last4  text not null check (account_last4 ~ '^[0-9]{4}$'),
  holder_name    text not null check (length(trim(holder_name)) between 2 and 80),
  account_enc    text,
  bank_book_path text check (bank_book_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  note           text check (length(note) <= 300),
  requested_by   uuid references public.profiles (id) on delete set null,
  decided_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz
);
-- one request waiting per gym
create unique index if not exists gym_bank_requests_one_pending on public.gym_bank_requests (gym_id) where status = 'pending';
create index if not exists gym_bank_requests_status_idx on public.gym_bank_requests (status, created_at);

alter table public.gym_bank_requests enable row level security;
drop policy if exists "gym bank requests: owners read" on public.gym_bank_requests;
create policy "gym bank requests: owners read" on public.gym_bank_requests for select to authenticated using (public.is_gym_staff(gym_id, true));
revoke all on public.gym_bank_requests from anon, authenticated;
grant select (id, gym_id, bank_code, account_last4, holder_name, status, note, created_at, decided_at) on public.gym_bank_requests to authenticated;

-- the bank book picture: a gym owner may upload to their own folder of kyc-docs too (trainers already could)
drop policy if exists "kyc: gym owner uploads own" on storage.objects;
create policy "kyc: gym owner uploads own" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'kyc-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.gym_staff s join public.profiles p on p.id = s.profile_id
      where s.profile_id = (select auth.uid()) and s.role = 'owner' and p.suspended_at is null and p.erased_at is null
    )
  );
