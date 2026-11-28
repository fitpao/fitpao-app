-- =====================================================================
-- What the client gets ready before a session at the gym, set by the trainer (README 6.59):
--   onsite_profiles.prep        the trainer's own list for every session (null = the app's list)
--   onsite_sessions.prep_extra  what the trainer asks for this one session
--   onsite_sessions.prep_done   what the client has ticked (the trainer sees how many are ready)
-- Written by the server only (after it checks who is asking); people read them through the app's server.
-- Run after 20261215000000_ad_graphics.sql. Safe to run twice.
-- =====================================================================

-- every item is 1–60 characters
create or replace function public.prep_items_ok(items text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(length(btrim(x)) between 1 and 60), true) from unnest(items) as x
$$;

alter table public.onsite_profiles add column if not exists prep text[];
alter table public.onsite_profiles drop constraint if exists onsite_profiles_prep_ok;
alter table public.onsite_profiles add constraint onsite_profiles_prep_ok check (prep is null or (cardinality(prep) <= 10 and public.prep_items_ok(prep)));

alter table public.onsite_sessions add column if not exists prep_extra text[] not null default '{}';
alter table public.onsite_sessions add column if not exists prep_done text[] not null default '{}';
alter table public.onsite_sessions drop constraint if exists onsite_sessions_prep_ok;
alter table public.onsite_sessions add constraint onsite_sessions_prep_ok check (
  cardinality(prep_extra) <= 6 and public.prep_items_ok(prep_extra) and cardinality(prep_done) <= 16 and public.prep_items_ok(prep_done)
);
