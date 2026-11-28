-- =====================================================================
-- Pictures people add themselves (README 6.54):
--   1. a profile picture for every account (public bucket "avatars", each user in their own folder);
--   2. graphics the admin uploads for the home promo cards: an ad's picture and a sponsor's picture
--      (the promo bucket gains the folders ads/ and sponsors/; campaigns/ already had banners).
-- Run after 20261213000000_gym_bank_review.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- 1. profile pictures
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- a signed-in user writes and removes files in their own folder only: avatars/{user id}/{file}
drop policy if exists "avatars: upload own" on storage.objects;
create policy "avatars: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and public.own_doc_path((select auth.uid()), name));
drop policy if exists "avatars: remove own" on storage.objects;
create policy "avatars: remove own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- profiles.avatar_url holds the file's path in that folder ("{user id}/{file}") — never an address somewhere else.
-- (the app never wrote anything else here; anything else is cleared)
update public.profiles set avatar_url = null where avatar_url is not null and not public.own_doc_path(id, avatar_url);
alter table public.profiles drop constraint if exists profiles_avatar_own;
alter table public.profiles add constraint profiles_avatar_own check (avatar_url is null or public.own_doc_path(id, avatar_url));

-- ---------------------------------------------------------------- 2. promo graphics
alter table public.ads add column if not exists image_path text;
alter table public.ads drop constraint if exists ads_image_path_ok;
alter table public.ads add constraint ads_image_path_ok check (image_path is null or (length(image_path) <= 200 and image_path ~ '^ads/[A-Za-z0-9._-]+$'));
grant select (image_path) on public.ads to authenticated;

alter table public.promo_partners add column if not exists sponsor_path text;
alter table public.promo_partners drop constraint if exists promo_partners_sponsor_ok;
alter table public.promo_partners add constraint promo_partners_sponsor_ok check (sponsor_path is null or (length(sponsor_path) <= 200 and sponsor_path ~ '^sponsors/[A-Za-z0-9._-]+$'));

-- the admin's browser uploads them; everyone can view them (as before)
drop policy if exists "promo: admin uploads" on storage.objects;
create policy "promo: admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'promo' and public.my_role() = 'admin' and (storage.foldername(name))[1] in ('campaigns', 'partners', 'ads', 'sponsors'));
