-- =====================================================================
-- Trainer profiles: application documents, the public coach page, changes the admin approves
--   * The application takes files: a certificate file for each certificate (up to 10; pictures or PDF), a profile
--     photo, the ID card, a selfie holding the ID card and the bank book page. They go to the private kyc-docs bucket
--     in the trainer's own folder (pictures are shrunk in the browser first; PDF up to 5 MB). Only the trainer and the
--     admin's server can open them, and every admin look is written to admin_audit.
--   * coach_profiles: what clients see on /coach/{id} (no login needed) and the QR on the business card opens.
--     Written by the server only: when the admin approves the application, and when the admin approves a change.
--   * coach_profile_requests: the trainer asks for a change (profile or payout bank account); nothing changes until
--     the admin approves. The admin cannot write a bank account themselves, only approve or turn down the trainer's.
--     Payouts keep going to the current account until a new one is approved.
--   * Once approved, the trainer's name changes only through such a request (a trigger stops a direct change).
-- Run after 20261128000000_one_home.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- storage
-- kyc-docs takes PDF too (certificates); the 10 MB bucket ceiling stays, the app keeps PDF to 5 MB
update storage.buckets
  set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
  where id = 'kyc-docs';

-- approved profile photos: public to read (the coach page), written only by the server (no policies for users)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('coach-photos', 'coach-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- a file in the trainer's own kyc-docs folder: "{trainer_id}/{name}" with a plain file name
create or replace function public.own_doc_path(p_owner uuid, p_path text)
returns boolean language sql immutable set search_path = '' as $$
  select p_path is null or (length(p_path) <= 200 and p_path ~ ('^' || p_owner::text || '/[A-Za-z0-9._-]+$') and p_path !~ '\.\.');
$$;

-- certificate list: [{name, path}] up to 10, each with its file in the trainer's folder
create or replace function public.cert_files_ok(p_owner uuid, p_files jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare f jsonb;
begin
  if p_files is null then return true; end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 10 then return false; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if jsonb_typeof(f) <> 'object' or jsonb_typeof(f -> 'name') <> 'string' or jsonb_typeof(f -> 'path') <> 'string' then return false; end if;
    if length(trim(f ->> 'name')) not between 2 and 120 or not public.own_doc_path(p_owner, f ->> 'path') then return false; end if;
  end loop;
  return true;
end $$;

-- ---------------------------------------------------------------- the application's documents
alter table public.trainer_applications
  add column if not exists cert_files     jsonb not null default '[]',
  add column if not exists photo_path     text,
  add column if not exists id_card_path   text,
  add column if not exists id_selfie_path text,
  add column if not exists legal_name     text;
alter table public.trainer_applications drop constraint if exists trainer_applications_docs_ok;
alter table public.trainer_applications add constraint trainer_applications_docs_ok check (
  public.cert_files_ok(trainer_id, cert_files)
  and public.own_doc_path(trainer_id, photo_path) and public.own_doc_path(trainer_id, id_card_path) and public.own_doc_path(trainer_id, id_selfie_path)
  and (legal_name is null or length(trim(legal_name)) between 2 and 120)
);

-- a new upload or a new answer counts as sending the application again
create or replace function public.trainer_applications_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT'
     or (new.certification, new.experience_years, new.specialties, new.social_url, new.about, new.cert_files, new.photo_path, new.id_card_path, new.id_selfie_path, new.legal_name)
        is distinct from (old.certification, old.experience_years, old.specialties, old.social_url, old.about, old.cert_files, old.photo_path, old.id_card_path, old.id_selfie_path, old.legal_name) then
    new.submitted_at := now();
  end if;
  return new;
end $$;

grant insert (trainer_id, certification, experience_years, specialties, social_url, about, cert_files, photo_path, id_card_path, id_selfie_path, legal_name)
  on public.trainer_applications to authenticated;
grant update (trainer_id, certification, experience_years, specialties, social_url, about, cert_files, photo_path, id_card_path, id_selfie_path, legal_name)
  on public.trainer_applications to authenticated;

-- ---------------------------------------------------------------- the public coach page
create table if not exists public.coach_profiles (
  trainer_id       uuid primary key references public.profiles (id) on delete cascade,
  photo_path       text check (length(photo_path) <= 200),           -- in coach-photos (public)
  headline         text check (length(headline) <= 120),
  about            text check (length(about) <= 1000),
  experience_years int check (experience_years between 0 and 60),
  specialties      text[] not null default '{}' check (cardinality(specialties) <= 8),
  -- [{name, verified, path?}]: path = the file in kyc-docs, never shown on the public page
  certs            jsonb not null default '[]' check (jsonb_typeof(certs) = 'array' and jsonb_array_length(certs) <= 10),
  social_url       text check (length(social_url) <= 300 and social_url ~* '^https?://\S+$'),
  published_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
drop trigger if exists coach_profiles_updated_at on public.coach_profiles;
create trigger coach_profiles_updated_at before update on public.coach_profiles for each row execute function public.set_updated_at();
alter table public.coach_profiles enable row level security;
drop policy if exists "coach profile: trainer reads own" on public.coach_profiles;
create policy "coach profile: trainer reads own" on public.coach_profiles for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.coach_profiles from anon, authenticated;
grant select on public.coach_profiles to authenticated;

-- trainers approved before this migration: their page starts from the application (certificates not yet checked)
insert into public.coach_profiles (trainer_id, headline, about, experience_years, specialties, certs, social_url)
select p.id, o.headline, coalesce(o.about, a.about), a.experience_years,
  case when cardinality(coalesce(o.specialties, '{}')) > 0 then o.specialties
       else coalesce((select array_agg(left(trim(s), 60)) from (select s from unnest(string_to_array(coalesce(a.specialties, ''), ',')) s where length(trim(s)) > 0 limit 8) x), '{}') end,
  coalesce((select jsonb_agg(jsonb_build_object('name', left(trim(c), 120), 'verified', false))
            from (select c from unnest(string_to_array(a.certification, ',')) c where length(trim(c)) >= 2 limit 10) y), '[]'),
  a.social_url
from public.profiles p
join public.trainer_applications a on a.trainer_id = p.id
left join public.onsite_profiles o on o.trainer_id = p.id
where p.role::text = 'trainer' and p.approved_at is not null
on conflict (trainer_id) do nothing;

-- ---------------------------------------------------------------- changes that wait for the admin
create table if not exists public.coach_profile_requests (
  id             uuid primary key default gen_random_uuid(),
  trainer_id     uuid not null references public.profiles (id) on delete cascade,
  kind           text not null check (kind in ('profile', 'bank')),
  -- profile: {name?, photo_path?, headline?, about?, experience_years?, specialties?, social_url?, certs?: [{name, path?}]}
  changes        jsonb not null default '{}' check (jsonb_typeof(changes) = 'object' and length(changes::text) <= 20000),
  -- bank: the full number is sealed by the server (BANK_ACCOUNT_KEY) and cleared once decided
  bank_code      text check (bank_code in ('kbank', 'scb', 'bbl', 'ktb', 'bay', 'ttb', 'gsb', 'uob')),
  account_last4  text check (account_last4 ~ '^[0-9]{4}$'),
  holder_name    text check (length(trim(holder_name)) between 2 and 80),
  account_enc    text,
  bank_book_path text,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  note           text check (length(note) <= 300),
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.profiles (id) on delete set null,
  seen_at        timestamptz,
  check (public.own_doc_path(trainer_id, bank_book_path)),
  check (kind <> 'bank' or (bank_code is not null and account_last4 is not null and holder_name is not null)),
  check ((status = 'pending') = (decided_at is null)),
  check (status <> 'rejected' or coalesce(length(trim(note)), 0) > 0)
);
create unique index if not exists coach_profile_requests_one_pending on public.coach_profile_requests (trainer_id, kind) where status = 'pending';
create index if not exists coach_profile_requests_queue on public.coach_profile_requests (status, created_at);
create index if not exists coach_profile_requests_trainer on public.coach_profile_requests (trainer_id, created_at desc);
alter table public.coach_profile_requests enable row level security;
drop policy if exists "profile requests: trainer reads own" on public.coach_profile_requests;
create policy "profile requests: trainer reads own" on public.coach_profile_requests for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.coach_profile_requests from anon, authenticated;
grant select (id, trainer_id, kind, changes, bank_code, account_last4, holder_name, bank_book_path, status, note, created_at, decided_at, seen_at)
  on public.coach_profile_requests to authenticated;

-- ---------------------------------------------------------------- the payout account: checked by the admin
alter table public.trainer_bank_accounts
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles (id) on delete set null;
grant select (trainer_id, bank_code, account_last4, holder_name, updated_at, verified_at) on public.trainer_bank_accounts to authenticated;

-- ---------------------------------------------------------------- the name on the page
-- an approved trainer's name is on their public page: it changes through a request the admin approves
-- (the server, the admin's tools and account erasure run without a user and are not stopped)
create or replace function public.profiles_trainer_name_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.full_name is distinct from old.full_name and old.role::text = 'trainer' and old.approved_at is not null
     and (select auth.uid()) = old.id then
    raise exception 'เทรนเนอร์เปลี่ยนชื่อได้ที่หน้าโปรไฟล์ของฉัน (รอแอดมินอนุมัติ)' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_trainer_name_lock on public.profiles;
create trigger profiles_trainer_name_lock before update of full_name on public.profiles
  for each row execute function public.profiles_trainer_name_lock();

-- ---------------------------------------------------------------- ทัวร์โค้ช: "เพิ่มบัญชีรับเงิน" is done once the account is sent
create or replace function public.guide_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r text;
  out jsonb;
begin
  if me is null then return null; end if;
  select p.role::text into r from public.profiles p where p.id = me;
  if r = 'client' then
    select jsonb_build_object(
      'role', 'client',
      'hidden', (select p.guide_hidden_at is not null from public.profiles p where p.id = me),
      'coach', exists (select 1 from public.coaching_relationships cr where cr.client_id = me and cr.status = 'active'),
      'workouts', exists (select 1 from public.workouts w where w.client_id = me and not w.is_rest_day),
      'intake', exists (select 1 from public.client_intakes i where i.client_id = me and i.status <> 'draft'),
      'set', exists (select 1 from public.set_logs s where s.client_id = me),
      'checkin', exists (select 1 from public.workout_checkins c where c.client_id = me),
      'meal', exists (select 1 from public.meal_logs m where m.client_id = me),
      'form', exists (select 1 from public.form_checks f where f.client_id = me),
      'chat', exists (select 1 from public.messages m where m.sender_id = me)
    ) into out;
  elsif r = 'trainer' then
    with mine as (
      select cr.client_id, cr.started_at from public.coaching_relationships cr where cr.trainer_id = me and cr.status = 'active'
    )
    select jsonb_build_object(
      'role', 'trainer',
      'hidden', (select p.guide_hidden_at is not null from public.profiles p where p.id = me),
      'clients', (select count(*) from mine),
      -- a payout account waiting for the admin counts: the trainer has done their part
      'bank', exists (select 1 from public.trainer_bank_accounts b where b.trainer_id = me)
              or exists (select 1 from public.coach_profile_requests q where q.trainer_id = me and q.kind = 'bank' and q.status = 'pending'),
      'plan', exists (select 1 from public.programs pr where pr.trainer_id = me) or exists (select 1 from public.meal_plans mp where mp.trainer_id = me),
      'form', exists (select 1 from public.form_checks f join mine on mine.client_id = f.client_id where f.status = 'reviewed' and f.reviewed_at >= mine.started_at),
      'meal', exists (select 1 from public.meal_logs m join mine on mine.client_id = m.client_id where m.trainer_feedback is not null and m.feedback_at >= mine.started_at),
      'chat', exists (select 1 from public.messages m where m.sender_id = me),
      'first_client', (select mine.client_id from mine order by mine.started_at limit 1),
      'intake_client', (select i.client_id from public.client_intakes i join mine on mine.client_id = i.client_id
                        where i.status in ('submitted', 'clearance') order by i.submitted_at limit 1),
      'pending_form', (select f.id from public.form_checks f join mine on mine.client_id = f.client_id
                       where f.status = 'pending' order by f.created_at limit 1),
      'photo_client', (select m.client_id from public.meal_logs m join mine on mine.client_id = m.client_id
                       where m.trainer_feedback is null order by m.created_at desc limit 1)
    ) into out;
  else
    return null;
  end if;
  return out;
end;
$$;
revoke all on function public.guide_state() from public, anon;
grant execute on function public.guide_state() to authenticated;
