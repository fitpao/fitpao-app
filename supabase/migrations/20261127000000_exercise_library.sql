-- =====================================================================
-- The shared exercise library: the built-in list plus every exercise a trainer typed that wasn't there yet.
--   exercise_library   one row per exercise; key = the name without case, spaces or punctuation, so
--                      "lat pull-down" and "Lat Pulldown" are the same exercise and the list doesn't fill with
--                      near-duplicates. status: builtin | new (a trainer added it, usable at once) | ok (the admin
--                      checked it) | hidden (taken out, or merged into another: merged_into)
--   add_exercises(names[])   a trainer's saved program or day adds its new names (and counts uses of known ones);
--                      at most 30 names a call and 100 new names a day per trainer
--   Every signed-in user reads the list (hidden names only when merged, so the old name leads to the kept one);
--   the admin tidies it through the server (หลังบ้าน → คลังท่าฝึก). Saved workouts keep the name they were saved with.
-- Run after 20261126000000_health_checks.sql. Safe to run twice.
-- =====================================================================

create or replace function public.exercise_key(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9ก-๙]+', '', 'g')
$$;

create table if not exists public.exercise_library (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 2 and 60 and name ~ '^[a-zA-Z0-9ก-๛ .,''’()/&+×-]+$'),
  key         text not null unique check (key = public.exercise_key(name) and length(key) between 2 and 60),
  status      text not null default 'new' check (status in ('builtin', 'new', 'ok', 'hidden')),
  merged_into uuid references public.exercise_library (id) on delete set null,
  added_by    uuid references public.profiles (id) on delete set null,
  uses        int not null default 0 check (uses >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (merged_into is null or (status = 'hidden' and merged_into <> id))
);
create index if not exists exercise_library_added_idx on public.exercise_library (added_by, created_at desc);

insert into public.exercise_library (name, key, status)
select n, public.exercise_key(n), 'builtin' from (values
  ('Back Squat'),
  ('Front Squat'),
  ('Goblet Squat'),
  ('Bulgarian Split Squat'),
  ('Leg Press'),
  ('Hack Squat'),
  ('Romanian Deadlift'),
  ('Conventional Deadlift'),
  ('Sumo Deadlift'),
  ('Hip Thrust'),
  ('Glute Bridge'),
  ('Walking Lunge'),
  ('Leg Extension'),
  ('Lying Leg Curl'),
  ('Seated Leg Curl'),
  ('Standing Calf Raise'),
  ('Bench Press'),
  ('Incline Bench Press'),
  ('Incline Dumbbell Press'),
  ('Dumbbell Fly'),
  ('Cable Crossover'),
  ('Push-up'),
  ('Dips'),
  ('Overhead Press'),
  ('Seated Dumbbell Press'),
  ('Lateral Raise'),
  ('Rear Delt Fly'),
  ('Face Pull'),
  ('Pull-up'),
  ('Lat Pulldown'),
  ('Barbell Row'),
  ('Seated Cable Row'),
  ('One-arm Dumbbell Row'),
  ('Chest-supported Row'),
  ('Barbell Curl'),
  ('Hammer Curl'),
  ('Preacher Curl'),
  ('Triceps Pushdown'),
  ('Overhead Triceps Extension'),
  ('Skull Crusher'),
  ('Plank'),
  ('Hanging Leg Raise'),
  ('Cable Crunch'),
  ('Farmer''s Carry'),
  ('Treadmill Incline Walk'),
  ('Rowing Machine'),
  ('Assault Bike')
) v(n)
on conflict (key) do nothing;

alter table public.exercise_library enable row level security;
drop policy if exists "exercise library: signed-in read" on public.exercise_library;
create policy "exercise library: signed-in read" on public.exercise_library for select to authenticated
  using (status <> 'hidden' or merged_into is not null);
revoke all on public.exercise_library from anon, authenticated;
grant select on public.exercise_library to authenticated;
grant select, insert, update on public.exercise_library to service_role;

-- a trainer (or the admin) saved exercises: add the new names, count uses of the known ones; returns how many were new
create or replace function public.add_exercises(p_names text[])
returns int language plpgsql security definer set search_path = '' as $$
declare
  raw text; nm text; k text; hit public.exercise_library; n int := 0; today int;
begin
  if public.my_role()::text not in ('trainer', 'admin') or not public.account_active() then
    raise exception 'only trainers add exercises';
  end if;
  select count(*) into today from public.exercise_library where added_by = auth.uid() and created_at > now() - interval '1 day';
  foreach raw in array coalesce(p_names[1:30], '{}'::text[]) loop
    nm := left(regexp_replace(btrim(coalesce(raw, '')), '\s+', ' ', 'g'), 60);
    k := public.exercise_key(nm);
    continue when length(k) < 2 or length(nm) < 2 or nm !~ '^[a-zA-Z0-9ก-๛ .,''’()/&+×-]+$' or nm ~* '(https?:|www\.|@|[0-9]{9,})';
    select * into hit from public.exercise_library where key = k;
    if found then
      update public.exercise_library set uses = uses + 1 where id = coalesce(hit.merged_into, hit.id);
    elsif today + n < 100 then
      insert into public.exercise_library (name, key, status, added_by, uses) values (nm, k, 'new', auth.uid(), 1)
      on conflict (key) do update set uses = public.exercise_library.uses + 1;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.add_exercises(text[]) from public, anon;
grant execute on function public.add_exercises(text[]) to authenticated, service_role;
