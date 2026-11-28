-- =====================================================================
-- Online Fitness Coaching Platform — schema เริ่มต้น
-- รันใน Supabase SQL Editor หรือ `supabase db push`
-- หลักการ: ความปลอดภัยของข้อมูลบังคับที่ Row Level Security (RLS)
--          ไม่ใช่ที่หน้าเว็บ — ต่อให้มีคนยิง API ตรงก็เห็นแค่ข้อมูลของตัวเอง
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.user_role as enum ('trainer', 'client');
create type public.plan_period as enum ('daily', 'weekly', 'monthly');
create type public.meal_slot as enum ('breakfast', 'lunch', 'dinner', 'snack', 'pre_workout', 'post_workout');
create type public.form_check_status as enum ('pending', 'reviewed');
create type public.subscription_status as enum ('pending', 'active', 'past_due', 'canceled', 'expired');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded');

-- ---------------------------------------------------------------------
-- Utility
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- แปลง text → uuid แบบไม่ throw (ใช้กับชื่อโฟลเดอร์ใน Storage)
create or replace function public.try_uuid(p text)
returns uuid language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- =====================================================================
-- 1) USERS & ROLES
-- =====================================================================
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.user_role not null,
  full_name   text not null default '',
  avatar_url  text,
  phone       text,
  invite_code text unique,              -- เฉพาะ trainer: รหัสให้ลูกค้าใช้ผูกบัญชี
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.coaching_relationships (
  id         uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  status     text not null default 'active' check (status in ('active', 'paused', 'ended')),
  started_at timestamptz not null default now(),
  unique (trainer_id, client_id),
  check (trainer_id <> client_id)
);
-- ลูกค้า 1 คนมีเทรนเนอร์ที่ active ได้ 1 คน
create unique index coaching_one_active_trainer on public.coaching_relationships (client_id)
  where status = 'active';
create index coaching_trainer_idx on public.coaching_relationships (trainer_id) where status = 'active';

-- ---- Helper functions ที่ใช้ใน RLS (security definer เพื่อเลี่ยง policy วนซ้ำ) ----
create or replace function public.is_trainer_of(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.trainer_id = auth.uid() and r.client_id = p_client and r.status = 'active'
  );
$$;

create or replace function public.is_client_of(p_trainer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.client_id = auth.uid() and r.trainer_id = p_trainer
  );
$$;

create or replace function public.is_relationship_member(p_relationship uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coaching_relationships r
    where r.id = p_relationship and auth.uid() in (r.trainer_id, r.client_id)
  );
$$;

create or replace function public.my_role()
returns public.user_role language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid();
$$;

-- ---- สร้าง profile อัตโนมัติเมื่อมีการสมัคร ----
create or replace function public.generate_invite_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- ตัด 0/O/1/I ที่สับสนง่าย
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role    public.user_role;
  v_code    text;
  v_trainer uuid;
begin
  v_role := case when new.raw_user_meta_data ->> 'role' = 'trainer'
                 then 'trainer'::public.user_role else 'client'::public.user_role end;

  insert into public.profiles (id, role, full_name, invite_code)
  values (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when v_role = 'trainer' then public.generate_invite_code() end
  );

  -- ลูกค้าที่กรอกรหัสเทรนเนอร์ตอนสมัคร → ผูกความสัมพันธ์ทันที
  if v_role = 'client' then
    v_code := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
    if v_code <> '' then
      select id into v_trainer from public.profiles
      where invite_code = v_code and role = 'trainer';
      if v_trainer is not null then
        insert into public.coaching_relationships (trainer_id, client_id)
        values (v_trainer, new.id)
        on conflict do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ลูกค้าผูกกับเทรนเนอร์ภายหลังด้วยรหัสเชิญ
create or replace function public.join_trainer(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_trainer uuid;
  v_rel     uuid;
begin
  if public.my_role() is distinct from 'client' then
    raise exception 'เฉพาะบัญชีลูกค้าเท่านั้นที่ใช้รหัสเชิญได้';
  end if;
  if exists (select 1 from public.coaching_relationships
             where client_id = auth.uid() and status = 'active') then
    raise exception 'บัญชีนี้มีเทรนเนอร์อยู่แล้ว';
  end if;

  select id into v_trainer from public.profiles
  where invite_code = upper(trim(p_code)) and role = 'trainer';
  if v_trainer is null then
    raise exception 'ไม่พบรหัสเชิญนี้';
  end if;

  insert into public.coaching_relationships (trainer_id, client_id, status)
  values (v_trainer, auth.uid(), 'active')
  on conflict (trainer_id, client_id) do update set status = 'active'
  returning id into v_rel;
  return v_rel;
end $$;

-- =====================================================================
-- 2) TRAINING PROGRAMS
--    program (ช่วงเวลา daily/weekly/monthly) → workouts (1 แถว = 1 วัน)
--    → workout_exercises (ท่า/เซ็ต/เรป/น้ำหนัก) → set_logs (ผลจริงของลูกค้า)
-- =====================================================================
create table public.programs (
  id         uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  title      text not null check (length(trim(title)) > 0),
  period     public.plan_period not null,
  start_date date not null,
  end_date   date not null,
  notes      text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index programs_client_idx on public.programs (client_id, start_date desc);

create table public.workouts (
  id             uuid primary key default gen_random_uuid(),
  program_id     uuid not null references public.programs (id) on delete cascade,
  client_id      uuid not null references public.profiles (id) on delete cascade, -- denormalized เพื่อ RLS/query เร็ว
  scheduled_date date not null,
  title          text not null default '',
  notes          text,
  is_rest_day    boolean not null default false,
  position       int not null default 0,
  created_at     timestamptz not null default now()
);
create index workouts_client_date_idx on public.workouts (client_id, scheduled_date);

create table public.workout_exercises (
  id           uuid primary key default gen_random_uuid(),
  workout_id   uuid not null references public.workouts (id) on delete cascade,
  position     int not null default 0,
  name         text not null check (length(trim(name)) > 0),
  sets         int not null check (sets between 1 and 20),
  reps         text not null,              -- "8-10", "12", "AMRAP", "45s"
  weight_kg    numeric(6, 2) check (weight_kg >= 0),
  rest_seconds int check (rest_seconds >= 0),
  tempo        text,                       -- เช่น "3-1-1-0"
  notes        text
);
create index workout_exercises_workout_idx on public.workout_exercises (workout_id, position);

create table public.workout_checkins (
  workout_id   uuid primary key references public.workouts (id) on delete cascade,
  client_id    uuid not null references public.profiles (id) on delete cascade,
  completed_at timestamptz not null default now(),
  rating       smallint check (rating between 1 and 5),  -- ความรู้สึกหลังเล่น 1–5
  client_note  text
);

create table public.set_logs (
  id                  uuid primary key default gen_random_uuid(),
  workout_exercise_id uuid not null references public.workout_exercises (id) on delete cascade,
  client_id           uuid not null references public.profiles (id) on delete cascade,
  set_number          int not null check (set_number >= 1),
  reps                int check (reps >= 0),
  weight_kg           numeric(6, 2) check (weight_kg >= 0),
  rpe                 numeric(3, 1) check (rpe between 1 and 10),
  logged_at           timestamptz not null default now(),
  unique (workout_exercise_id, set_number)
);

-- ตรวจว่า workout เป็นของลูกค้าที่ล็อกอินอยู่
create or replace function public.owns_workout(p_workout uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workouts w where w.id = p_workout and w.client_id = auth.uid());
$$;
create or replace function public.owns_workout_exercise(p_exercise uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workout_exercises e
    join public.workouts w on w.id = e.workout_id
    where e.id = p_exercise and w.client_id = auth.uid()
  );
$$;
create or replace function public.trains_workout(p_workout uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workouts w where w.id = p_workout and public.is_trainer_of(w.client_id));
$$;

-- สร้างโปรแกรมทั้งก้อนใน transaction เดียว (security invoker → RLS ยังทำงาน)
-- payload: { client_id, title, period, start_date, end_date, notes,
--            days: [{ date, title, notes, is_rest_day,
--                     exercises: [{ name, sets, reps, weight_kg, rest_seconds, tempo, notes }] }] }
create or replace function public.create_program(payload jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_program uuid;
  v_client  uuid := (payload ->> 'client_id')::uuid;
  v_workout uuid;
  d record;
  e record;
begin
  insert into public.programs (trainer_id, client_id, title, period, start_date, end_date, notes)
  values (
    auth.uid(), v_client, payload ->> 'title',
    (payload ->> 'period')::public.plan_period,
    (payload ->> 'start_date')::date, (payload ->> 'end_date')::date,
    nullif(payload ->> 'notes', '')
  )
  returning id into v_program;

  for d in select value as day, ordinality as pos
           from jsonb_array_elements(payload -> 'days') with ordinality loop
    insert into public.workouts (program_id, client_id, scheduled_date, title, notes, is_rest_day, position)
    values (
      v_program, v_client, (d.day ->> 'date')::date,
      coalesce(d.day ->> 'title', ''), nullif(d.day ->> 'notes', ''),
      coalesce((d.day ->> 'is_rest_day')::boolean, false), d.pos
    )
    returning id into v_workout;

    for e in select value as ex, ordinality as pos
             from jsonb_array_elements(coalesce(d.day -> 'exercises', '[]'::jsonb)) with ordinality loop
      insert into public.workout_exercises (workout_id, position, name, sets, reps, weight_kg, rest_seconds, tempo, notes)
      values (
        v_workout, e.pos, e.ex ->> 'name', (e.ex ->> 'sets')::int, e.ex ->> 'reps',
        nullif(e.ex ->> 'weight_kg', '')::numeric, nullif(e.ex ->> 'rest_seconds', '')::int,
        nullif(e.ex ->> 'tempo', ''), nullif(e.ex ->> 'notes', '')
      );
    end loop;
  end loop;

  return v_program;
end $$;

-- =====================================================================
-- 3) MEAL PLANS
-- =====================================================================
create table public.meal_plans (
  id               uuid primary key default gen_random_uuid(),
  trainer_id       uuid not null references public.profiles (id) on delete cascade,
  client_id        uuid not null references public.profiles (id) on delete cascade,
  title            text not null check (length(trim(title)) > 0),
  period           public.plan_period not null check (period in ('daily', 'weekly')),
  start_date       date not null,
  end_date         date not null,
  target_calories  int check (target_calories >= 0),
  target_protein_g int check (target_protein_g >= 0),
  target_carbs_g   int check (target_carbs_g >= 0),
  target_fat_g     int check (target_fat_g >= 0),
  notes            text,
  created_at       timestamptz not null default now(),
  check (end_date >= start_date)
);
create index meal_plans_client_idx on public.meal_plans (client_id, start_date desc);

create table public.meals (
  id             uuid primary key default gen_random_uuid(),
  meal_plan_id   uuid not null references public.meal_plans (id) on delete cascade,
  client_id      uuid not null references public.profiles (id) on delete cascade,
  scheduled_date date not null,
  slot           public.meal_slot not null,
  position       int not null default 0,
  name           text not null check (length(trim(name)) > 0),
  description    text,                     -- วัตถุดิบ/ปริมาณ เช่น "อกไก่ 150 g, ข้าวกล้อง 1 ทัพพี"
  calories       int check (calories >= 0),
  protein_g      numeric(6, 1) check (protein_g >= 0),
  carbs_g        numeric(6, 1) check (carbs_g >= 0),
  fat_g          numeric(6, 1) check (fat_g >= 0)
);
create index meals_client_date_idx on public.meals (client_id, scheduled_date);

create table public.meal_logs (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.profiles (id) on delete cascade,
  meal_id          uuid references public.meals (id) on delete set null,
  log_date         date not null,
  photo_path       text not null,            -- path ใน bucket meal-photos: {client_id}/{file}
  client_note      text,
  trainer_feedback text,
  feedback_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index meal_logs_client_date_idx on public.meal_logs (client_id, log_date desc);

create or replace function public.create_meal_plan(payload jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_plan   uuid;
  v_client uuid := (payload ->> 'client_id')::uuid;
  d record;
  m record;
begin
  insert into public.meal_plans (trainer_id, client_id, title, period, start_date, end_date,
                                 target_calories, target_protein_g, target_carbs_g, target_fat_g, notes)
  values (
    auth.uid(), v_client, payload ->> 'title', (payload ->> 'period')::public.plan_period,
    (payload ->> 'start_date')::date, (payload ->> 'end_date')::date,
    nullif(payload ->> 'target_calories', '')::int, nullif(payload ->> 'target_protein_g', '')::int,
    nullif(payload ->> 'target_carbs_g', '')::int, nullif(payload ->> 'target_fat_g', '')::int,
    nullif(payload ->> 'notes', '')
  )
  returning id into v_plan;

  for d in select value as day from jsonb_array_elements(payload -> 'days') loop
    for m in select value as meal, ordinality as pos
             from jsonb_array_elements(coalesce(d.day -> 'meals', '[]'::jsonb)) with ordinality loop
      insert into public.meals (meal_plan_id, client_id, scheduled_date, slot, position, name, description,
                                calories, protein_g, carbs_g, fat_g)
      values (
        v_plan, v_client, (d.day ->> 'date')::date, (m.meal ->> 'slot')::public.meal_slot, m.pos,
        m.meal ->> 'name', nullif(m.meal ->> 'description', ''),
        nullif(m.meal ->> 'calories', '')::int, nullif(m.meal ->> 'protein_g', '')::numeric,
        nullif(m.meal ->> 'carbs_g', '')::numeric, nullif(m.meal ->> 'fat_g', '')::numeric
      );
    end loop;
  end loop;

  return v_plan;
end $$;

-- =====================================================================
-- 4) FORM CHECK (วิดีโอตรวจฟอร์ม)
-- =====================================================================
create table public.form_checks (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.profiles (id) on delete cascade,
  exercise_name text not null check (length(trim(exercise_name)) > 0),
  video_path    text not null,               -- path ใน bucket form-videos: {client_id}/{file}
  client_note   text,
  status        public.form_check_status not null default 'pending',
  score         smallint check (score between 1 and 10),
  summary       text,                         -- สรุปจากเทรนเนอร์
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index form_checks_client_idx on public.form_checks (client_id, created_at desc);
create index form_checks_pending_idx on public.form_checks (status, created_at) where status = 'pending';

create table public.form_check_comments (
  id                 uuid primary key default gen_random_uuid(),
  form_check_id      uuid not null references public.form_checks (id) on delete cascade,
  author_id          uuid not null references public.profiles (id) on delete cascade,
  body               text not null check (length(trim(body)) > 0),
  video_time_seconds numeric(7, 2) check (video_time_seconds >= 0),  -- คอมเมนต์ผูกกับวินาทีในคลิป
  created_at         timestamptz not null default now()
);
create index form_check_comments_idx on public.form_check_comments (form_check_id, created_at);

create or replace function public.can_view_form_check(p_form_check uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.form_checks f
    where f.id = p_form_check and (f.client_id = auth.uid() or public.is_trainer_of(f.client_id))
  );
$$;

-- =====================================================================
-- 5) CHAT (1 ห้องต่อ 1 คู่ trainer–client = coaching_relationship)
-- =====================================================================
create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.coaching_relationships (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text,
  image_path      text,                      -- path ใน bucket chat-images: {relationship_id}/{file}
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  check (length(trim(coalesce(body, ''))) > 0 or image_path is not null)
);
create index messages_thread_idx on public.messages (relationship_id, created_at desc);

-- =====================================================================
-- 6) PACKAGES / SUBSCRIPTIONS / PAYMENTS
--    เขียนได้เฉพาะฝั่ง server ด้วย secret key (ผ่าน webhook ของ payment gateway)
-- =====================================================================
create table public.packages (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  duration_months int not null check (duration_months > 0),
  price_satang    int not null check (price_satang >= 0),   -- เก็บเป็นสตางค์ เลี่ยงปัญหาทศนิยม
  description     text,
  features        text[] not null default '{}',
  is_active       boolean not null default true,
  sort_order      int not null default 0
);

create table public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  client_id            uuid not null references public.profiles (id) on delete cascade,
  package_id           uuid not null references public.packages (id),
  status               public.subscription_status not null default 'pending',
  current_period_start timestamptz,
  current_period_end   timestamptz,
  canceled_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index subscriptions_client_idx on public.subscriptions (client_id, created_at desc);
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  client_id       uuid not null references public.profiles (id) on delete cascade,
  amount_satang   int not null check (amount_satang >= 0),
  currency        text not null default 'THB',
  provider        text not null,              -- mock | stripe | omise | promptpay
  provider_ref    text,                       -- id ฝั่ง gateway (checkout session / charge id)
  status          public.payment_status not null default 'pending',
  paid_at         timestamptz,
  raw_event       jsonb,
  created_at      timestamptz not null default now()
);
create index payments_client_idx on public.payments (client_id, created_at desc);
create unique index payments_provider_ref_idx on public.payments (provider, provider_ref) where provider_ref is not null;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.profiles               enable row level security;
alter table public.coaching_relationships enable row level security;
alter table public.programs               enable row level security;
alter table public.workouts               enable row level security;
alter table public.workout_exercises      enable row level security;
alter table public.workout_checkins       enable row level security;
alter table public.set_logs               enable row level security;
alter table public.meal_plans             enable row level security;
alter table public.meals                  enable row level security;
alter table public.meal_logs              enable row level security;
alter table public.form_checks            enable row level security;
alter table public.form_check_comments    enable row level security;
alter table public.messages               enable row level security;
alter table public.packages               enable row level security;
alter table public.subscriptions          enable row level security;
alter table public.payments               enable row level security;

-- ---- profiles ----
create policy "profiles: read self, my clients, my trainer" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_trainer_of(id) or public.is_client_of(id));
create policy "profiles: update self" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---- coaching_relationships ----
create policy "relationships: members read" on public.coaching_relationships
  for select to authenticated
  using ((select auth.uid()) in (trainer_id, client_id));
create policy "relationships: trainer updates status" on public.coaching_relationships
  for update to authenticated
  using (trainer_id = (select auth.uid())) with check (trainer_id = (select auth.uid()));

-- ---- programs / workouts / exercises: trainer เขียน, client อ่าน ----
create policy "programs: client reads own" on public.programs
  for select to authenticated using (client_id = (select auth.uid()));
create policy "programs: trainer manages" on public.programs
  for all to authenticated
  using (public.is_trainer_of(client_id))
  with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));

create policy "workouts: client reads own" on public.workouts
  for select to authenticated using (client_id = (select auth.uid()));
create policy "workouts: trainer manages" on public.workouts
  for all to authenticated
  using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));

create policy "exercises: client reads own" on public.workout_exercises
  for select to authenticated using (public.owns_workout(workout_id));
create policy "exercises: trainer manages" on public.workout_exercises
  for all to authenticated
  using (public.trains_workout(workout_id)) with check (public.trains_workout(workout_id));

-- ---- checkins & set logs: client เขียน, trainer อ่าน ----
create policy "checkins: client manages own" on public.workout_checkins
  for all to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()) and public.owns_workout(workout_id));
create policy "checkins: trainer reads" on public.workout_checkins
  for select to authenticated using (public.is_trainer_of(client_id));

create policy "set_logs: client manages own" on public.set_logs
  for all to authenticated
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid()) and public.owns_workout_exercise(workout_exercise_id));
create policy "set_logs: trainer reads" on public.set_logs
  for select to authenticated using (public.is_trainer_of(client_id));

-- ---- meal plans ----
create policy "meal_plans: client reads own" on public.meal_plans
  for select to authenticated using (client_id = (select auth.uid()));
create policy "meal_plans: trainer manages" on public.meal_plans
  for all to authenticated
  using (public.is_trainer_of(client_id))
  with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));

create policy "meals: client reads own" on public.meals
  for select to authenticated using (client_id = (select auth.uid()));
create policy "meals: trainer manages" on public.meals
  for all to authenticated
  using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));

create policy "meal_logs: client reads own" on public.meal_logs
  for select to authenticated using (client_id = (select auth.uid()));
create policy "meal_logs: client inserts own" on public.meal_logs
  for insert to authenticated with check (client_id = (select auth.uid()));
create policy "meal_logs: client deletes unreviewed" on public.meal_logs
  for delete to authenticated using (client_id = (select auth.uid()) and feedback_at is null);
create policy "meal_logs: trainer reads" on public.meal_logs
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "meal_logs: trainer gives feedback" on public.meal_logs
  for update to authenticated
  using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));

-- ---- form checks ----
create policy "form_checks: client reads own" on public.form_checks
  for select to authenticated using (client_id = (select auth.uid()));
create policy "form_checks: client submits" on public.form_checks
  for insert to authenticated with check (client_id = (select auth.uid()) and status = 'pending');
create policy "form_checks: client deletes pending" on public.form_checks
  for delete to authenticated using (client_id = (select auth.uid()) and status = 'pending');
create policy "form_checks: trainer reads" on public.form_checks
  for select to authenticated using (public.is_trainer_of(client_id));
create policy "form_checks: trainer reviews" on public.form_checks
  for update to authenticated
  using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));

create policy "fc_comments: participants read" on public.form_check_comments
  for select to authenticated using (public.can_view_form_check(form_check_id));
create policy "fc_comments: participants write" on public.form_check_comments
  for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_view_form_check(form_check_id));
create policy "fc_comments: author deletes" on public.form_check_comments
  for delete to authenticated using (author_id = (select auth.uid()));

-- ---- chat ----
create policy "messages: members read" on public.messages
  for select to authenticated using (public.is_relationship_member(relationship_id));
create policy "messages: members send" on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_relationship_member(relationship_id));
create policy "messages: recipient marks read" on public.messages
  for update to authenticated
  using (public.is_relationship_member(relationship_id) and sender_id <> (select auth.uid()))
  with check (public.is_relationship_member(relationship_id) and sender_id <> (select auth.uid()));

-- ---- billing (อ่านอย่างเดียวจาก client; เขียนผ่าน secret key ฝั่ง server) ----
create policy "packages: anyone reads active" on public.packages
  for select to anon, authenticated using (is_active);
create policy "subscriptions: client reads own" on public.subscriptions
  for select to authenticated using (client_id = (select auth.uid()) or public.is_trainer_of(client_id));
create policy "payments: client reads own" on public.payments
  for select to authenticated using (client_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Column-level privileges: ให้ UPDATE ได้เฉพาะคอลัมน์ที่ควรแก้
-- (RLS คุม "แถวไหน", GRANT คุม "คอลัมน์ไหน")
-- ---------------------------------------------------------------------
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

revoke update on public.coaching_relationships from authenticated;
grant update (status) on public.coaching_relationships to authenticated;
revoke insert on public.coaching_relationships from authenticated;   -- สร้างผ่าน join_trainer() เท่านั้น

revoke update on public.meal_logs from authenticated;
grant update (trainer_feedback, feedback_at) on public.meal_logs to authenticated;

revoke update on public.form_checks from authenticated;
grant update (status, score, summary, reviewed_at) on public.form_checks to authenticated;

revoke update on public.messages from authenticated;
grant update (read_at) on public.messages to authenticated;

revoke insert, update, delete on public.packages, public.subscriptions, public.payments from anon, authenticated;

-- =====================================================================
-- REALTIME: เปิดให้ตาราง messages ส่ง event แบบ real-time (เคารพ RLS)
-- =====================================================================
alter publication supabase_realtime add table public.messages;

-- =====================================================================
-- STORAGE: 3 buckets แบบ private + policy ตามโฟลเดอร์
--   form-videos/{client_id}/...   meal-photos/{client_id}/...   chat-images/{relationship_id}/...
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('form-videos', 'form-videos', false, 52428800,   -- 50 MB (เพดานไฟล์ของ Supabase Free)
     array['video/mp4', 'video/quicktime', 'video/webm']),
  ('meal-photos', 'meal-photos', false, 10485760,
     array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('chat-images', 'chat-images', false, 10485760,
     array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic'])
on conflict (id) do nothing;

create policy "media: client uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('form-videos', 'meal-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "media: client and trainer read" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos')
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_trainer_of(public.try_uuid((storage.foldername(name))[1]))
    )
  );
create policy "media: client deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "chat-images: members upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-images'
    and public.is_relationship_member(public.try_uuid((storage.foldername(name))[1]))
  );
create policy "chat-images: members read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-images'
    and public.is_relationship_member(public.try_uuid((storage.foldername(name))[1]))
  );
