-- =====================================================================
-- Case files for trainers + moving a suspended trainer's clients
--   trainer_cases   one complaint or problem about a trainer: category, summary, open → closed with an outcome
--                   (no action / warning / suspended / banned / reinstated). Admin only (read through the server).
--   case_notes      the case's timeline, append-only: notes, evidence, contact with the trainer or clients, actions
--                   taken (suspend, move clients, cancel sessions, refunds). Nobody edits or deletes a note.
--   admin_move_clients(from, to, clients[])  moves online clients from one trainer to another in one step (the old
--                   relationship is ended, history is kept); server key only, after the admin check.
-- Run after 20261121000000_marketing.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.trainer_cases (
  id         uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  category   text not null check (category in ('no_show', 'conduct', 'safety', 'off_app', 'fraud', 'quality', 'privacy', 'other')),
  summary    text not null check (length(trim(summary)) between 5 and 1000),
  status     text not null default 'open' check (status in ('open', 'closed')),
  outcome    text check (outcome in ('no_action', 'warning', 'suspended', 'banned', 'reinstated')),
  opened_by  uuid references public.profiles (id) on delete set null,
  opened_at  timestamptz not null default now(),
  closed_by  uuid references public.profiles (id) on delete set null,
  closed_at  timestamptz,
  check ((status = 'closed') = (closed_at is not null)),
  check (status = 'open' or outcome is not null)
);
create index if not exists trainer_cases_trainer_idx on public.trainer_cases (trainer_id, opened_at desc);
create index if not exists trainer_cases_open_idx on public.trainer_cases (opened_at) where status = 'open';

create table if not exists public.case_notes (
  id         uuid primary key default gen_random_uuid(),
  case_id    uuid not null references public.trainer_cases (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  kind       text not null check (kind in ('note', 'evidence', 'contact', 'action')),
  body       text not null check (length(trim(body)) between 2 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists case_notes_case_idx on public.case_notes (case_id, created_at);

-- a closed case stays closed (open a new one); what was written stays written
create or replace function public.trainer_cases_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.trainer_id <> old.trainer_id or new.opened_at <> old.opened_at or new.summary <> old.summary or new.category <> old.category then
    raise exception 'a case keeps its trainer, category and summary (add a note instead)';
  end if;
  if old.status = 'closed' then raise exception 'a closed case stays closed (open a new one)'; end if;
  return new;
end $$;
drop trigger if exists trainer_cases_guard on public.trainer_cases;
create trigger trainer_cases_guard before update on public.trainer_cases for each row execute function public.trainer_cases_guard();

alter table public.trainer_cases enable row level security;
alter table public.case_notes enable row level security;
-- no policies: nobody reads these from the browser; the admin pages read them with the server key
revoke all on public.trainer_cases from anon, authenticated;
revoke all on public.case_notes from anon, authenticated;
grant select, insert, update on public.trainer_cases to service_role;
revoke delete on public.trainer_cases from service_role;
grant select, insert on public.case_notes to service_role;
revoke update, delete on public.case_notes from service_role;

-- move online clients from one trainer to another (the admin page checks who is asking, then calls this)
create or replace function public.admin_move_clients(p_from uuid, p_to uuid, p_clients uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare c uuid; n int := 0;
begin
  if p_from = p_to then raise exception 'choose another trainer'; end if;
  if not exists (select 1 from public.profiles where id = p_to and role::text = 'trainer' and approved_at is not null and suspended_at is null) then
    raise exception 'the new trainer must be approved and not suspended';
  end if;
  foreach c in array coalesce(p_clients, '{}'::uuid[]) loop
    if exists (select 1 from public.coaching_relationships where client_id = c and trainer_id = p_from and status = 'active') then
      update public.coaching_relationships set status = 'ended' where client_id = c and status = 'active';
      insert into public.coaching_relationships (trainer_id, client_id, status) values (p_to, c, 'active')
      on conflict (trainer_id, client_id) do update set status = 'active', started_at = now();
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.admin_move_clients(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_move_clients(uuid, uuid, uuid[]) to service_role;
