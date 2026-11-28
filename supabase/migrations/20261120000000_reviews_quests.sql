-- =====================================================================
-- Trainer reviews + Phase 3, step 5: gym check-in and quests
--   trainer_reviews  stars 1–5 and a short text from clients who really trained with the trainer (a session done with
--                    them, or an online package paid to them at least 7 days ago). One per client per trainer, the
--                    client may edit it; the trainer may reply once; the admin may hide one with a reason (audited),
--                    never change it. Read by the server for หาเทรนเนอร์; people read their own rows directly.
--   quest_players    a client who turned quests on: nickname (boards show it, never the real name), board opt-in,
--                    a friend code for the buddy quest. No row = quests off (opt-in).
--   quest_friends    who added whom by friend code (buddies = both directions)
--   gym_visits       a client's check-in at a gym, once per gym per day:
--                      qr   the rotating QR on a partner gym's counter screen (signed with gyms.checkin_secret)
--                      gps  the phone's position within 150 m of the gym's pin, at the moment of pressing check in;
--                           the position itself is not kept, only how far from the pin it was. It counts once a
--                           workout is logged or a session is done that day (status pending until then).
--                    A jump between gyms faster than 120 km/h → flagged until the admin decides (audited).
--   quests           platform quests (seeded below, the admin adds seasonal ones) and partner gyms' own quests
--                    ("check in N times this month → a free day pass at our counter")
--   quest_claims     a finished quest: XP, and for a gym's quest a reward code its staff confirm at the counter once
-- XP and levels are worked out from these real events in src/lib/quests.ts (no weight or body figures anywhere).
-- Run after 20261119000000_mobile_find_notify.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- reviews
create table if not exists public.trainer_reviews (
  id          uuid primary key default gen_random_uuid(),
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  client_id   uuid not null references public.profiles (id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  body        text check (length(body) <= 500),
  reply       text check (length(trim(reply)) between 1 and 300),
  replied_at  timestamptz,
  hidden_at   timestamptz,
  hidden_by   uuid references public.profiles (id) on delete set null,
  hide_reason text check (length(trim(hide_reason)) between 2 and 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (trainer_id, client_id),
  check (trainer_id <> client_id),
  check ((reply is null) = (replied_at is null)),
  check ((hidden_at is null) = (hide_reason is null))
);
create index if not exists trainer_reviews_trainer_idx on public.trainer_reviews (trainer_id, created_at desc);

-- only real clients review; the trainer replies once; nothing changes who wrote it
create or replace function public.trainer_reviews_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.trainer_id <> old.trainer_id or new.client_id <> old.client_id or new.created_at <> old.created_at) then
    raise exception 'a review keeps its trainer, client and date';
  end if;
  if tg_op = 'INSERT' or new.rating is distinct from old.rating or new.body is distinct from old.body then
    if not exists (select 1 from public.onsite_sessions s where s.client_id = new.client_id and s.trainer_id = new.trainer_id and s.status = 'done')
       and not exists (select 1 from public.payments p where p.client_id = new.client_id and p.trainer_id = new.trainer_id and p.status = 'succeeded' and p.paid_at <= now() - interval '7 days') then
      raise exception 'only clients who trained with this trainer can review them';
    end if;
    new.updated_at := now();
  end if;
  if tg_op = 'UPDATE' and old.replied_at is not null and (new.reply is distinct from old.reply or new.replied_at is distinct from old.replied_at) then
    raise exception 'the trainer replies once';
  end if;
  return new;
end $$;
drop trigger if exists trainer_reviews_guard on public.trainer_reviews;
create trigger trainer_reviews_guard before insert or update on public.trainer_reviews for each row execute function public.trainer_reviews_guard();

alter table public.trainer_reviews enable row level security;
drop policy if exists "reviews: client reads own" on public.trainer_reviews;
create policy "reviews: client reads own" on public.trainer_reviews for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "reviews: trainer reads theirs" on public.trainer_reviews;
create policy "reviews: trainer reads theirs" on public.trainer_reviews for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.trainer_reviews from anon, authenticated;
grant select (id, trainer_id, client_id, rating, body, reply, replied_at, hidden_at, hide_reason, created_at, updated_at) on public.trainer_reviews to authenticated;
grant select, insert, update, delete on public.trainer_reviews to service_role;

-- ---------------------------------------------------------------- the counter screen's secret (server only)
alter table public.gyms add column if not exists checkin_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
-- signed-in users read gyms through a column list that doesn't include it (20261116000000_phase2_foundation.sql)

-- ---------------------------------------------------------------- players and friends
create table if not exists public.quest_players (
  client_id   uuid primary key references public.profiles (id) on delete cascade,
  playing     boolean not null default true,
  nickname    text not null check (length(trim(nickname)) between 2 and 20),
  board       boolean not null default false,
  friend_code text not null unique check (friend_code ~ '^[2-9A-HJ-NP-Z]{6}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.quest_players enable row level security;
drop policy if exists "quest players: read own" on public.quest_players;
create policy "quest players: read own" on public.quest_players for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.quest_players from anon, authenticated;
grant select on public.quest_players to authenticated;
grant select, insert, update, delete on public.quest_players to service_role;

create table if not exists public.quest_friends (
  client_id  uuid not null references public.quest_players (client_id) on delete cascade,
  friend_id  uuid not null references public.quest_players (client_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (client_id, friend_id),
  check (client_id <> friend_id)
);
create index if not exists quest_friends_friend_idx on public.quest_friends (friend_id);
alter table public.quest_friends enable row level security;
drop policy if exists "quest friends: read own" on public.quest_friends;
create policy "quest friends: read own" on public.quest_friends for select to authenticated using (client_id = (select auth.uid()) or friend_id = (select auth.uid()));
revoke all on public.quest_friends from anon, authenticated;
grant select on public.quest_friends to authenticated;
grant select, insert, update, delete on public.quest_friends to service_role;

-- ---------------------------------------------------------------- check-ins
create table if not exists public.gym_visits (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles (id) on delete cascade,
  gym_id      uuid not null references public.gyms (id) on delete cascade,
  at          timestamptz not null default now(),
  day         date not null,                                   -- the Bangkok date
  method      text not null check (method in ('qr', 'gps')),
  status      text not null check (status in ('ok', 'pending', 'flagged', 'void')),
  distance_m  int check (distance_m between 0 and 100000),     -- gps: how far from the gym's pin (the position isn't kept)
  flag        text check (length(flag) <= 200),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  unique (client_id, gym_id, day),
  check ((method = 'gps') = (distance_m is not null)),
  check (status <> 'flagged' or flag is not null)
);
create index if not exists gym_visits_client_idx on public.gym_visits (client_id, at desc);
create index if not exists gym_visits_gym_idx on public.gym_visits (gym_id, day);
create index if not exists gym_visits_flagged_idx on public.gym_visits (at) where status = 'flagged';
alter table public.gym_visits enable row level security;
drop policy if exists "gym visits: read own" on public.gym_visits;
create policy "gym visits: read own" on public.gym_visits for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.gym_visits from anon, authenticated;
grant select (id, client_id, gym_id, at, day, method, status, distance_m, reviewed_at) on public.gym_visits to authenticated;
grant select, insert, update, delete on public.gym_visits to service_role;

-- ---------------------------------------------------------------- quests
create table if not exists public.quests (
  id           uuid primary key default gen_random_uuid(),
  code         text unique check (code ~ '^[a-z0-9-]{2,30}$'),          -- the seeded platform quests
  kind         text not null check (kind in ('explore', 'consistency', 'buddy', 'season', 'gym')),
  title        text not null check (length(trim(title)) between 2 and 60),
  description  text not null check (length(trim(description)) between 2 and 200),
  metric       text not null check (metric in ('new_gyms', 'partner_gyms', 'train_days', 'no_miss', 'buddy', 'checkin_days', 'gym_visits', 'week_days')),
  target       int not null check (target between 1 and 60),
  period       text not null check (period in ('week', 'month', 'once')),
  xp           int not null check (xp between 0 and 500),
  gym_id       uuid references public.gyms (id) on delete cascade,      -- a partner gym's own quest (counts check-ins there)
  reward_kind  text check (reward_kind in ('daypass', 'discount')),
  reward_label text check (length(trim(reward_label)) between 2 and 100),
  active       boolean not null default true,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((metric = 'gym_visits') = (gym_id is not null)),
  check ((kind = 'gym') = (gym_id is not null)),
  check ((reward_kind is null) = (reward_label is null)),
  check (reward_kind is null or gym_id is not null)                       -- rewards are handed over at a gym's counter
);
create index if not exists quests_gym_idx on public.quests (gym_id) where gym_id is not null;
alter table public.quests enable row level security;
drop policy if exists "quests: signed-in users read active" on public.quests;
create policy "quests: signed-in users read active" on public.quests for select to authenticated using (active);
drop policy if exists "quests: gym staff read own" on public.quests;
create policy "quests: gym staff read own" on public.quests for select to authenticated using (gym_id is not null and public.is_gym_staff(gym_id));
revoke all on public.quests from anon, authenticated;
grant select (id, code, kind, title, description, metric, target, period, xp, gym_id, reward_kind, reward_label, active, created_at) on public.quests to authenticated;
grant select, insert, update, delete on public.quests to service_role;

insert into public.quests (code, kind, title, description, metric, target, period, xp) values
  ('explore',     'explore',     'นักสำรวจ',          'เช็คอินยิมใหม่ 3 แห่งในเดือนนี้',                                         'new_gyms',     3,  'month', 50),
  ('partners',    'explore',     'ทัวร์ยิมพันธมิตร',   'เช็คอินครบทุกยิมพันธมิตรของฟิตเป้า',                                       'partner_gyms', 1,  'once',  80),
  ('train-12',    'consistency', 'สม่ำเสมอ 12 วัน',    'ฝึก 12 วันใน 4 สัปดาห์ (ออนไลน์ เทรนกับเทรนเนอร์ หรือเช็คอินยิม)',          'train_days',   12, 'month', 60),
  ('no-miss',     'consistency', 'ไม่ขาดนัด',          'เทรนกับเทรนเนอร์ 4 ครั้งในเดือนนี้ โดยไม่ขาดนัดเลย',                       'no_miss',      4,  'month', 40),
  ('week-5',      'consistency', '5 วันใน 1 สัปดาห์',   'ฝึก 5 วันในสัปดาห์นี้ (จันทร์–อาทิตย์)',                                    'week_days',    5,  'week',  40),
  ('buddy',       'buddy',       'ฝึกคู่หู',            'เช็คอินยิมเดียวกับเพื่อนในวันเดียวกัน 2 ครั้งในเดือนนี้ ได้แต้มทั้งคู่',        'buddy',        2,  'month', 40),
  ('checkin-12',  'season',      'เช็คอิน 12 วัน',      'เช็คอินยิม 12 วันในเดือนนี้',                                              'checkin_days', 12, 'month', 50)
on conflict (code) do nothing;

-- ---------------------------------------------------------------- finished quests and rewards
create table if not exists public.quest_claims (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.profiles (id) on delete cascade,
  quest_id       uuid not null references public.quests (id) on delete restrict,   -- quests are switched off, never deleted
  period         text not null check (period ~ '^(once|[0-9]{4}-[0-9]{2}|[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
  xp             int not null check (xp between 0 and 500),
  reward_kind    text check (reward_kind in ('daypass', 'discount')),
  reward_label   text check (length(trim(reward_label)) between 2 and 100),
  reward_gym_id  uuid references public.gyms (id) on delete set null,
  reward_code    text unique check (reward_code ~ '^[2-9A-HJ-NP-Z]{6}$'),
  reward_status  text check (reward_status in ('ready', 'used')),
  reward_expires date,
  used_at        timestamptz,
  used_by        uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (client_id, quest_id, period),
  check ((reward_kind is null) = (reward_code is null) and (reward_code is null) = (reward_status is null) and (reward_code is null) = (reward_expires is null)),
  check ((reward_status = 'used') = (used_at is not null))
);
create index if not exists quest_claims_client_idx on public.quest_claims (client_id, created_at desc);
create index if not exists quest_claims_gym_idx on public.quest_claims (reward_gym_id, reward_status) where reward_gym_id is not null;
alter table public.quest_claims enable row level security;
drop policy if exists "quest claims: read own" on public.quest_claims;
create policy "quest claims: read own" on public.quest_claims for select to authenticated using (client_id = (select auth.uid()));
drop policy if exists "quest claims: gym staff read their rewards" on public.quest_claims;
create policy "quest claims: gym staff read their rewards" on public.quest_claims for select to authenticated using (reward_gym_id is not null and public.is_gym_staff(reward_gym_id));
revoke all on public.quest_claims from anon, authenticated;
grant select on public.quest_claims to authenticated;
grant select, insert, update, delete on public.quest_claims to service_role;

-- a reward is used once: only ready → used, never back
create or replace function public.quest_claims_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.client_id <> old.client_id or new.quest_id <> old.quest_id or new.period <> old.period or new.xp <> old.xp
     or new.reward_code is distinct from old.reward_code or (new.reward_gym_id is distinct from old.reward_gym_id and new.reward_gym_id is not null) then
    raise exception 'a finished quest keeps what it gave';
  end if;
  if old.reward_status = 'used' and new.reward_status is distinct from 'used' then
    raise exception 'a used reward stays used';
  end if;
  return new;
end $$;
drop trigger if exists quest_claims_guard on public.quest_claims;
create trigger quest_claims_guard before update on public.quest_claims for each row execute function public.quest_claims_guard();

grant usage, select on all sequences in schema public to service_role;
