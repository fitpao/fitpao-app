-- =====================================================================
-- PAR-Q+ kept once, checked before each session at the gym
--   The client answers once (client_intakes) and the answers stay. Before a session the trainer reads what is on
--   file and asks "anything new since last time?":
--     no change → the trainer records it (with the session)          health_checks kind 'confirm', by trainer
--     a change  → the trainer asks the client to update it in the app  client_intakes.health_ask_*, kind 'ask'
--                 the client edits their own answers (never the trainer) → kind 'update' with what changed
--   PAR-Q+ is valid for 12 months: after that the client reviews the saved answers and confirms (no retyping).
--   client_intakes.health_confirmed_at   last time someone checked the answers still hold
--   health_checks                        the history, append-only; the client and their online coach read it,
--                                        a gym trainer sees it through the server only while they have a pack together
-- Run after 20261125000000_ad_admin.sql. Safe to run twice.
-- =====================================================================

alter table public.client_intakes add column if not exists health_confirmed_at timestamptz;
alter table public.client_intakes add column if not exists health_ask_at timestamptz;
alter table public.client_intakes add column if not exists health_ask_by uuid references public.profiles (id) on delete set null;
alter table public.client_intakes add column if not exists health_ask_note text check (length(health_ask_note) <= 200);

create table if not exists public.health_checks (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('done', 'update', 'confirm', 'ask')),
  by_role    text not null check (by_role in ('client', 'trainer')),
  by_id      uuid references public.profiles (id) on delete set null,
  session_id uuid references public.onsite_sessions (id) on delete set null,
  changes    text[] not null default '{}' check (cardinality(changes) <= 40),
  created_at timestamptz not null default now()
);
create index if not exists health_checks_client_idx on public.health_checks (client_id, created_at desc);

alter table public.health_checks enable row level security;
drop policy if exists "health checks: client reads own" on public.health_checks;
create policy "health checks: client reads own" on public.health_checks for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "health checks: coach reads" on public.health_checks;
create policy "health checks: coach reads" on public.health_checks for select to authenticated using (public.is_trainer_of(client_id));

-- written by the server only (after its checks); nobody edits or deletes the history
revoke all on public.health_checks from anon, authenticated;
grant select on public.health_checks to authenticated;
grant select, insert on public.health_checks to service_role;
revoke update, delete, truncate on public.health_checks from service_role;
