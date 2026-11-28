-- =====================================================================
-- A gym or a trainer sends their own graphic for their ad; the admin approves it before it shows (README 6.55),
-- so every card on the client home keeps one look (CI). The picture waits in the sender's private pic-staging folder;
-- on approval the server copies it to the public promo bucket (promo/ads/…) and sets ads.image_path.
-- Pictures the admin uploads go live at once (6.54). Run after 20261214000000_pictures.sql. Safe to run twice.
-- =====================================================================

alter table public.ads add column if not exists image_pending text;
alter table public.ads add column if not exists image_by uuid references public.profiles (id) on delete set null;
alter table public.ads add column if not exists image_sent_at timestamptz;
alter table public.ads add column if not exists image_note text;
alter table public.ads drop constraint if exists ads_image_pending_ok;
-- the sender's own staged file: "{sender id}/{file}"
alter table public.ads add constraint ads_image_pending_ok check (
  image_pending is null or (image_by is not null and length(image_pending) <= 200 and image_pending ~ ('^' || image_by::text || '/[A-Za-z0-9._-]+$'))
);
alter table public.ads drop constraint if exists ads_image_note_len;
alter table public.ads add constraint ads_image_note_len check (length(image_note) <= 300);
create index if not exists ads_image_pending_idx on public.ads (image_sent_at) where image_pending is not null;

-- the owner sees whether their picture is waiting or why it was turned down (written by the server only)
grant select (image_sent_at, image_note) on public.ads to authenticated;
