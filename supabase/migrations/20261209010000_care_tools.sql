-- =====================================================================
-- Four things that make training at the gym easier (README 6.45):
--   1) chat with the trainer at the gym (gym_threads / gym_messages), apart from the online coach's chat
--   2) reminders a day and 2 hours before a session, in the app, on the phone (web push) and on LINE
--   3) weekly bookings (standing_bookings): the app books each new week until the pack is used up
--   4) the recap after a session: what was done (onsite_sessions.log) with the trainer's note
-- Run after 20261209000000_move_session.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- 1) chat at the gym
-- one thread per client and trainer who have (or had in the last 30 days) a pack at the gym
create table if not exists public.gym_threads (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles (id) on delete cascade,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (client_id, trainer_id)
);
alter table public.gym_threads enable row level security;

-- may these two talk about training at the gym now: a paid pack between them, running or ended in the last 30 days
create or replace function public.gym_chat_open(p_client uuid, p_trainer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.session_packs k
    where k.client_id = p_client and k.trainer_id = p_trainer and k.status = 'paid'
      and (k.expires_on is null or k.expires_on >= (now() at time zone 'Asia/Bangkok')::date - 30)
  );
$$;
revoke execute on function public.gym_chat_open(uuid, uuid) from public, anon, authenticated;

create or replace function public.is_gym_thread_member(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.gym_threads t where t.id = p_thread and (select auth.uid()) in (t.client_id, t.trainer_id));
$$;
-- may the caller write in this thread now (a member, the pack still open, the account not suspended)
create or replace function public.can_post_gym_thread(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_threads t
    where t.id = p_thread and (select auth.uid()) in (t.client_id, t.trainer_id) and public.gym_chat_open(t.client_id, t.trainer_id)
  ) and public.account_active();
$$;
revoke execute on function public.is_gym_thread_member(uuid) from public, anon;
revoke execute on function public.can_post_gym_thread(uuid) from public, anon;
grant execute on function public.is_gym_thread_member(uuid) to authenticated;
grant execute on function public.can_post_gym_thread(uuid) to authenticated;

drop policy if exists "gym_threads: members read" on public.gym_threads;
create policy "gym_threads: members read" on public.gym_threads for select to authenticated
  using ((select auth.uid()) in (client_id, trainer_id));
revoke all on public.gym_threads from anon, authenticated;
grant select on public.gym_threads to authenticated;
grant select, insert, delete on public.gym_threads to service_role;

-- the thread for me and the other person (made the first time), or an error when we have no pack between us
create or replace function public.open_gym_thread(p_other uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c uuid;
  t uuid;
  v uuid;
begin
  if me is null or not public.account_active() then raise exception 'ต้องเข้าสู่ระบบ'; end if;
  if public.gym_chat_open(me, p_other) then c := me; t := p_other;
  elsif public.gym_chat_open(p_other, me) then c := p_other; t := me;
  else raise exception 'แชทได้เฉพาะคนที่มีแพ็กเทรนที่ยิมด้วยกัน'; end if;
  insert into public.gym_threads (client_id, trainer_id) values (c, t) on conflict (client_id, trainer_id) do nothing;
  select id into v from public.gym_threads where client_id = c and trainer_id = t;
  return v;
end $$;
revoke execute on function public.open_gym_thread(uuid) from public, anon;
grant execute on function public.open_gym_thread(uuid) to authenticated;

create table if not exists public.gym_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.gym_threads (id) on delete cascade,
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  body       text check (length(body) <= 4000),
  image_path text check (public.path_in_folder(image_path, thread_id)),   -- chat-images/{thread_id}/...
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  check (length(trim(coalesce(body, ''))) > 0 or image_path is not null)
);
create index if not exists gym_messages_thread_idx on public.gym_messages (thread_id, created_at desc);
alter table public.gym_messages enable row level security;
drop policy if exists "gym_messages: members read" on public.gym_messages;
create policy "gym_messages: members read" on public.gym_messages for select to authenticated using (public.is_gym_thread_member(thread_id));
drop policy if exists "gym_messages: members send" on public.gym_messages;
create policy "gym_messages: members send" on public.gym_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and read_at is null and public.can_post_gym_thread(thread_id));
drop policy if exists "gym_messages: recipient marks read" on public.gym_messages;
create policy "gym_messages: recipient marks read" on public.gym_messages for update to authenticated
  using (public.is_gym_thread_member(thread_id) and sender_id <> (select auth.uid()))
  with check (public.is_gym_thread_member(thread_id) and sender_id <> (select auth.uid()));
revoke all on public.gym_messages from anon, authenticated;
grant select, insert on public.gym_messages to authenticated;
grant update (read_at) on public.gym_messages to authenticated;
grant select, insert, update, delete on public.gym_messages to service_role;

-- pictures in the same private bucket as the online chat, in the thread's folder
drop policy if exists "chat-images: gym members upload" on storage.objects;
create policy "chat-images: gym members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-images' and public.can_post_gym_thread(public.try_uuid((storage.foldername(name))[1])));
drop policy if exists "chat-images: gym members read" on storage.objects;
create policy "chat-images: gym members read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-images' and public.is_gym_thread_member(public.try_uuid((storage.foldername(name))[1])));

do $$ begin
  alter publication supabase_realtime add table public.gym_messages;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------- 2) reminders before sessions
alter table public.onsite_sessions add column if not exists reminded_soon_at timestamptz;   -- the 2-hour one (reminded_at: the day before)

-- what each person wants (no row: everything on, LINE off until linked)
create table if not exists public.notify_prefs (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  day_before boolean not null default true,
  two_hours  boolean not null default true,
  push       boolean not null default true,
  line       boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notify_prefs enable row level security;
drop policy if exists "notify_prefs: own" on public.notify_prefs;
create policy "notify_prefs: own" on public.notify_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.notify_prefs from anon, authenticated;
grant select, insert, update on public.notify_prefs to authenticated;
grant select, insert, update, delete on public.notify_prefs to service_role;

-- a phone or browser that may show notifications (Web Push); written by the server after it checks the address
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh     text not null check (length(p256dh) <= 200),
  auth       text not null check (length(auth) <= 100),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_subscriptions: own read" on public.push_subscriptions;
create policy "push_subscriptions: own read" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon, authenticated;
grant select (id, user_id, created_at) on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- LINE: the person adds the fitpao LINE account as a friend and types a one-time code; the webhook links the two
create table if not exists public.line_links (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  line_user_id text not null unique check (line_user_id ~ '^U[0-9a-f]{32}$'),
  linked_at    timestamptz not null default now()
);
create table if not exists public.line_link_codes (
  code       text primary key check (code ~ '^[0-9]{6}$'),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.line_links enable row level security;
alter table public.line_link_codes enable row level security;
drop policy if exists "line_links: own read" on public.line_links;
create policy "line_links: own read" on public.line_links for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.line_links, public.line_link_codes from anon, authenticated;
grant select (user_id, linked_at) on public.line_links to authenticated;
grant select, insert, update, delete on public.line_links, public.line_link_codes to service_role;

-- ---------------------------------------------------------------- 3) weekly bookings
create table if not exists public.standing_bookings (
  id         uuid primary key default gen_random_uuid(),
  pack_id    uuid not null references public.session_packs (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  -- [{"dow": 1..7 (Monday 1), "time": "18:00"}], up to 4 a week
  picks      jsonb not null check (jsonb_typeof(picks) = 'array' and jsonb_array_length(picks) between 1 and 4),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  ended_at   timestamptz,
  ended_why  text check (length(ended_why) <= 100)
);
create unique index if not exists standing_one_active on public.standing_bookings (pack_id) where active;
alter table public.standing_bookings enable row level security;
drop policy if exists "standing: client reads own" on public.standing_bookings;
create policy "standing: client reads own" on public.standing_bookings for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "standing: trainer reads" on public.standing_bookings;
create policy "standing: trainer reads" on public.standing_bookings for select to authenticated
  using (exists (select 1 from public.session_packs k where k.id = pack_id and k.trainer_id = (select auth.uid())));
revoke all on public.standing_bookings from anon, authenticated;
grant select on public.standing_bookings to authenticated;
grant select, insert, update, delete on public.standing_bookings to service_role;

-- ---------------------------------------------------------------- 4) the recap: what was done in the session
-- [{"name": "Back Squat", "sets": [{"kg": 60, "reps": 10}, ...]}], written by the trainer (server checks it)
alter table public.onsite_sessions add column if not exists log jsonb
  check (log is null or (jsonb_typeof(log) = 'array' and jsonb_array_length(log) <= 30 and length(log::text) <= 20000));
alter table public.onsite_sessions add column if not exists logged_at timestamptz;
grant select (log, logged_at) on public.onsite_sessions to authenticated;
