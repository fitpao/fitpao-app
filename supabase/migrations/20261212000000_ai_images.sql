-- =====================================================================
-- AI images (README 6.48): the team makes pictures with OpenAI's GPT Image model (from words, or by editing a
-- reference picture), keeps them in a library, and approves each one before the app shows it anywhere.
-- Drafts and reference pictures stay in a private bucket (the server hands out short signed links); an approved
-- picture is copied to the public bucket ai-assets and can be put in a "slot" (a place in the app, e.g. the
-- เทรนออนไลน์ card on the client home). The OpenAI key lives on the server only (OPENAI_API_KEY).
-- Run after 20261211000000_wellness_billing.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.ai_images (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('generate', 'edit')),
  prompt         text not null check (length(trim(prompt)) between 3 and 4000),
  title          text check (length(title) <= 80),
  model          text not null check (length(model) between 1 and 60),
  size           text not null check (size ~ '^(auto|[0-9]{3,4}x[0-9]{3,4})$'),
  quality        text not null check (quality in ('low', 'medium', 'high', 'auto')),
  background     text not null default 'auto' check (background in ('auto', 'opaque', 'transparent')),
  status         text not null default 'draft' check (status in ('draft', 'approved', 'rejected', 'archived')),
  path           text not null check (path ~ '^drafts/[0-9a-f-]{36}\.(png|webp|jpg)$'),    -- ai-drafts bucket
  public_path    text check (public_path ~ '^approved/[0-9a-f-]{36}\.(png|webp|jpg)$'),    -- ai-assets bucket
  ref_paths      text[] not null default '{}' check (cardinality(ref_paths) <= 8),            -- ai-drafts/refs/... or drafts/...
  parent_id      uuid references public.ai_images (id) on delete set null,                   -- edited from a library picture
  width          int check (width between 64 and 4096),
  height         int check (height between 64 and 4096),
  bytes          int check (bytes between 1 and 20971520),
  tokens_in      int check (tokens_in >= 0),
  tokens_out     int check (tokens_out >= 0),
  reject_reason  text check (length(reject_reason) <= 300),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz,
  constraint ai_images_approved_has_file check (status <> 'approved' or (public_path is not null and decided_at is not null)),
  constraint ai_images_rejected_has_reason check (status <> 'rejected' or (decided_at is not null))
);
create index if not exists ai_images_status_idx on public.ai_images (status, created_at desc);
create index if not exists ai_images_creator_idx on public.ai_images (created_by, created_at desc);

-- a place in the app that shows an approved picture (README 6.48 lists them; lib/ai-images.ts SLOTS)
create table if not exists public.ai_image_slots (
  slot        text primary key check (slot ~ '^[a-z0-9][a-z0-9._-]{2,59}$'),
  image_id    uuid not null references public.ai_images (id) on delete restrict,
  public_path text not null check (public_path ~ '^approved/[0-9a-f-]{36}\.(png|webp|jpg)$'),
  alt         text not null default '' check (length(alt) <= 120),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- only an approved picture goes in a slot, and the slot keeps its file
create or replace function public.ai_slot_guard() returns trigger language plpgsql set search_path = public as $$
declare img record;
begin
  select status, public_path into img from ai_images where id = new.image_id;
  if img is null or img.status <> 'approved' or img.public_path is null then
    raise exception 'only an approved picture can be used in the app';
  end if;
  new.public_path := img.public_path;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ai_slot_guard on public.ai_image_slots;
create trigger ai_slot_guard before insert or update on public.ai_image_slots for each row execute function public.ai_slot_guard();

-- a picture in use stays approved (take it out of its slots first); a decision once made keeps its file and time
create or replace function public.ai_image_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'approved' and new.status <> 'approved' and exists (select 1 from ai_image_slots where image_id = old.id) then
    raise exception 'this picture is in use in the app: take it out of its places first';
  end if;
  if new.prompt <> old.prompt or new.kind <> old.kind or new.model <> old.model or new.path <> old.path or new.created_by is distinct from old.created_by then
    raise exception 'how a picture was made is kept as it was';
  end if;
  return new;
end $$;
drop trigger if exists ai_image_guard on public.ai_images;
create trigger ai_image_guard before update on public.ai_images for each row execute function public.ai_image_guard();

-- the back office reads and writes with the secret key (no browser policies); the app reads which picture is where
alter table public.ai_images enable row level security;
alter table public.ai_image_slots enable row level security;
drop policy if exists "ai slots: everyone reads" on public.ai_image_slots;
create policy "ai slots: everyone reads" on public.ai_image_slots for select to anon, authenticated using (true);
revoke all on public.ai_images from anon, authenticated;
revoke all on public.ai_image_slots from anon, authenticated;
grant select (slot, public_path, alt, updated_at) on public.ai_image_slots to anon, authenticated;
grant select, insert, update, delete on public.ai_images, public.ai_image_slots to service_role;

-- ---------------------------------------------------------------- storage
-- ai-drafts (private): pictures waiting for a decision and the reference pictures the admin uploads
-- ai-assets (public): approved pictures only (the server copies them there on approval)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('ai-drafts', 'ai-drafts', false, 20971520, array['image/png', 'image/webp', 'image/jpeg']),
  ('ai-assets', 'ai-assets', true, 20971520, array['image/png', 'image/webp', 'image/jpeg'])
on conflict (id) do nothing;

-- the admin's browser uploads reference pictures to ai-drafts/refs/{admin id}/…; nothing else from a browser
drop policy if exists "ai-drafts: admin uploads references" on storage.objects;
create policy "ai-drafts: admin uploads references" on storage.objects for insert to authenticated
  with check (bucket_id = 'ai-drafts' and public.my_role() = 'admin'
              and (storage.foldername(name))[1] = 'refs' and (storage.foldername(name))[2] = (select auth.uid())::text);
