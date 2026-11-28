-- =====================================================================
-- Pictures and words trainers and gyms change themselves, live at once (README 6.43): a trainer's cover, headline,
-- about, years and specialties; a gym's logo, cover, hours, amenities and a few words. The name, face photo and
-- certificates still wait for the admin (coach_profile_requests). Every self-made change is kept with the value
-- before in self_edits, for the team to see and put back.
-- Run after 20261208000000_meal_planner.sql. Safe to run twice.
-- =====================================================================

alter table public.coach_profiles add column if not exists cover_path text check (length(cover_path) <= 200);   -- in coach-photos (public)
alter table public.gyms add column if not exists logo_path text check (length(logo_path) <= 200);               -- in gym-photos (public)
alter table public.gyms add column if not exists cover_path text check (length(cover_path) <= 200);
alter table public.gyms add column if not exists about text check (length(about) <= 600);
grant select (logo_path, cover_path, about) on public.gyms to authenticated;

-- a picture waits here (the uploader's own folder, private) until the server checks it and publishes it
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('pic-staging', 'pic-staging', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "pic-staging: own folder in" on storage.objects;
create policy "pic-staging: own folder in" on storage.objects for insert to authenticated
  with check (bucket_id = 'pic-staging' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "pic-staging: own folder read" on storage.objects;
create policy "pic-staging: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'pic-staging' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "pic-staging: own folder delete" on storage.objects;
create policy "pic-staging: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pic-staging' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- gyms' logos and covers: public to read, written only by the server (no policies for users)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('gym-photos', 'gym-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.self_edits (
  id           uuid primary key default gen_random_uuid(),
  at           timestamptz not null default now(),
  by_user      uuid not null references public.profiles (id) on delete cascade,
  target_type  text not null check (target_type in ('coach', 'gym')),
  target_id    uuid not null,
  field        text not null check (field in ('cover_path', 'logo_path', 'headline', 'about', 'experience_years', 'specialties', 'open_hours', 'amenities')),
  before       jsonb,
  after        jsonb,
  reverted_at  timestamptz,
  reverted_by  uuid references public.profiles (id),
  revert_reason text check (length(revert_reason) <= 300)
);
create index if not exists self_edits_at_idx on public.self_edits (at desc);
alter table public.self_edits enable row level security;
drop policy if exists "self_edits: admin reads" on public.self_edits;
create policy "self_edits: admin reads" on public.self_edits for select to authenticated using (public.my_role() = 'admin');
revoke all on public.self_edits from anon, authenticated;
grant select on public.self_edits to authenticated;
grant select, insert, update on public.self_edits to service_role;
