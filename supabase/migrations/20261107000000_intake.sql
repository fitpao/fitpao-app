-- =====================================================================
-- Phase B1: health screening (PAR-Q+) + goals → coach review → auto-generated plans
--   client_intakes   one row per client; the client fills it, the coach reads it
--   screening        computed by the database from the answers (never trusted from the browser)
--   submit_intake()  client sends it to the coach; heart/chest/dizziness/doctor answers hold the plan
--   approve_intake() coach approves; a held intake needs the medical clearance confirmed
--   medical-docs     private bucket for doctor's notes / medical reports
-- =====================================================================

create type public.intake_status as enum ('draft', 'submitted', 'clearance', 'approved');

create table public.client_intakes (
  client_id          uuid primary key references public.profiles (id) on delete cascade,
  -- health (PAR-Q+ page 1: 7 yes/no questions, true = yes)
  parq               boolean[] not null default '{f,f,f,f,f,f,f}' check (cardinality(parq) = 7 and array_position(parq, null) is null),
  condition_tags     text[] not null default '{}' check (cardinality(condition_tags) <= 20),
  conditions         text check (length(conditions) <= 1000),
  medications        text check (length(medications) <= 1000),
  surgeries          text check (length(surgeries) <= 1000),
  pregnant           boolean not null default false,
  injuries           jsonb not null default '[]' check (jsonb_typeof(injuries) = 'array' and jsonb_array_length(injuries) <= 7),
  medical_files      jsonb not null default '[]' check (jsonb_typeof(medical_files) = 'array' and jsonb_array_length(medical_files) <= 10),
  emergency_name     text check (length(emergency_name) <= 80),
  emergency_phone    text check (emergency_phone ~ '^[0-9+() -]{6,20}$'),
  consent_at         timestamptz,
  health_done_at     timestamptz,
  -- body & goals
  sex                text check (sex in ('male', 'female')),
  age                int check (age between 15 and 90),
  height_cm          numeric(5, 1) check (height_cm between 120 and 230),
  weight_kg          numeric(5, 2) check (weight_kg between 25 and 300),
  body_fat_pct       numeric(4, 1) check (body_fat_pct between 2 and 70),
  bmr_kcal           int check (bmr_kcal between 500 and 5000),       -- from a BIA scan, if any
  activity           text check (activity in ('sedentary', 'light', 'moderate', 'active', 'very')),
  goal               text check (goal in ('fat_loss', 'recomp', 'muscle_gain', 'health')),
  experience         text check (experience in ('beginner', 'intermediate', 'advanced')),
  days_per_week      int check (days_per_week between 2 and 6),
  session_min        int check (session_min in (45, 60, 75)),
  equipment          text check (equipment in ('gym', 'home', 'bodyweight')),
  diet               text check (diet in ('omni', 'no_pork', 'no_beef', 'pescatarian', 'vegetarian', 'vegan')),
  allergies          text[] not null default '{}' check (allergies <@ array['shellfish', 'fish', 'dairy', 'egg', 'peanut', 'treenut', 'soy', 'gluten']),
  allergy_other      text check (length(allergy_other) <= 200),
  dislikes           text check (length(dislikes) <= 300),
  meals_per_day      int check (meals_per_day in (3, 4, 5)),
  -- review (written by the database / RPCs only)
  screening_level    text not null default 'clear' check (screening_level in ('clear', 'adjusted', 'review', 'clearance')),
  screening_reasons  text[] not null default '{}',
  status             public.intake_status not null default 'draft',
  submitted_at       timestamptz,
  clearance_received_at timestamptz,
  approved_at        timestamptz,
  approved_by        uuid references public.profiles (id) on delete set null,
  updated_at         timestamptz not null default now()
);
create trigger client_intakes_updated_at before update on public.client_intakes
  for each row execute function public.set_updated_at();

-- PAR-Q+ page 1 rules used by this platform:
--   Q1 Q2 Q3 Q7 → medical clearance before training (plan held, coach approves after clearance)
--   Q4 Q5 / pregnant → coach reviews before the plan goes live
--   Q6 or an injury → program adjusts around it
create or replace function public.parq_screen(p_parq boolean[], p_pregnant boolean, p_injuries jsonb)
returns table (level text, reasons text[]) language plpgsql immutable as $$
declare
  r text[] := '{}';
begin
  if p_parq[1] then r := array_append(r, 'โรคหัวใจหรือความดันโลหิตสูง'); end if;
  if p_parq[2] then r := array_append(r, 'เจ็บหน้าอก'); end if;
  if p_parq[3] then r := array_append(r, 'เวียนศีรษะหรือหมดสติ'); end if;
  if p_parq[7] then r := array_append(r, 'แพทย์ให้ออกกำลังภายใต้การดูแลเท่านั้น'); end if;
  if cardinality(r) > 0 then return query select 'clearance'::text, r; return; end if;
  if p_parq[4] then r := array_append(r, 'มีโรคเรื้อรัง'); end if;
  if p_pregnant then r := array_append(r, 'ตั้งครรภ์หรือคลอดภายใน 12 เดือน'); end if;
  if p_parq[5] then r := array_append(r, 'ทานยาประจำ'); end if;
  if cardinality(r) > 0 then return query select 'review'::text, r; return; end if;
  if p_parq[6] or jsonb_array_length(coalesce(p_injuries, '[]')) > 0 then
    return query select 'adjusted'::text, array['ปรับท่าตามอาการบาดเจ็บ']; return;
  end if;
  return query select 'clear'::text, '{}'::text[];
end $$;

-- screening always recomputed from the answers; changing risky answers after approval sends it back to the coach
create or replace function public.client_intakes_screen()
returns trigger language plpgsql as $$
declare
  s record;
begin
  select * into s from public.parq_screen(new.parq, new.pregnant, new.injuries);
  new.screening_level := s.level;
  new.screening_reasons := s.reasons;
  -- a hold for medical clearance stays until the coach confirms it, even if the answers are changed to "no"
  if tg_op = 'UPDATE' and old.status = 'clearance' and s.level <> 'clearance' then
    new.screening_level := 'clearance';
    new.screening_reasons := old.screening_reasons || array['แก้คำตอบหลังถูกพักไว้ โค้ชต้องคุยกับลูกค้าก่อน'];
  end if;
  if tg_op = 'UPDATE' and old.status in ('submitted', 'approved') and new.status = old.status
     and (new.parq is distinct from old.parq or new.pregnant is distinct from old.pregnant)
     and s.level in ('review', 'clearance') then
    new.status := case s.level when 'clearance' then 'clearance'::public.intake_status else 'submitted'::public.intake_status end;
    new.approved_at := null;
    new.approved_by := null;
    new.clearance_received_at := null;
  end if;
  -- medical files must sit in the client's own folder
  if exists (
    select 1 from jsonb_array_elements(new.medical_files) f
    where jsonb_typeof(f) <> 'object' or coalesce(f ->> 'path', '') not like new.client_id::text || '/%' or length(coalesce(f ->> 'name', '')) > 120
  ) then
    raise exception 'ไฟล์เอกสารไม่ถูกต้อง';
  end if;
  return new;
end $$;
create trigger client_intakes_screen before insert or update on public.client_intakes
  for each row execute function public.client_intakes_screen();

alter table public.client_intakes enable row level security;
create policy "intakes: client manages own" on public.client_intakes
  for all to authenticated
  using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()) and public.my_role() = 'client');
create policy "intakes: trainer reads" on public.client_intakes
  for select to authenticated using (public.is_trainer_of(client_id));

-- clients write their answers; review columns only through the RPCs below
revoke insert, update, delete on public.client_intakes from anon, authenticated;
grant insert (client_id, parq, condition_tags, conditions, medications, surgeries, pregnant, injuries, medical_files, emergency_name, emergency_phone,
              consent_at, health_done_at, sex, age, height_cm, weight_kg, body_fat_pct, bmr_kcal, activity, goal, experience, days_per_week,
              session_min, equipment, diet, allergies, allergy_other, dislikes, meals_per_day)
  on public.client_intakes to authenticated;
-- client_id is included because PostgREST upserts SET every posted column (RLS still pins it to auth.uid())
grant update (client_id, parq, condition_tags, conditions, medications, surgeries, pregnant, injuries, medical_files, emergency_name, emergency_phone,
              consent_at, health_done_at, sex, age, height_cm, weight_kg, body_fat_pct, bmr_kcal, activity, goal, experience, days_per_week,
              session_min, equipment, diet, allergies, allergy_other, dislikes, meals_per_day)
  on public.client_intakes to authenticated;

-- client sends the intake to the coach
create or replace function public.submit_intake()
returns public.intake_status language plpgsql security definer set search_path = '' as $$
declare
  i public.client_intakes;
begin
  select * into i from public.client_intakes where client_id = auth.uid() for update;
  if not found or i.health_done_at is null or i.consent_at is null then
    raise exception 'กรอกแบบประเมินสุขภาพให้ครบก่อน';
  end if;
  if i.sex is null or i.age is null or i.height_cm is null or i.weight_kg is null or i.goal is null or i.activity is null
     or i.experience is null or i.days_per_week is null or i.session_min is null or i.equipment is null or i.diet is null or i.meals_per_day is null then
    raise exception 'กรอกข้อมูลร่างกายและเป้าหมายให้ครบก่อน';
  end if;
  if i.status = 'approved' and i.screening_level not in ('review', 'clearance') then
    -- goals changed after approval: the coach just re-plans, no new hold
    update public.client_intakes set submitted_at = now() where client_id = auth.uid();
    return 'approved';
  end if;
  update public.client_intakes
    set status = case when i.screening_level = 'clearance' and i.clearance_received_at is null then 'clearance'::public.intake_status else 'submitted'::public.intake_status end,
        submitted_at = now(), approved_at = null, approved_by = null
    where client_id = auth.uid()
    returning status into i.status;
  return i.status;
end $$;

-- coach approves; an intake held for medical clearance needs p_clearance_received = true
create or replace function public.approve_intake(p_client uuid, p_clearance_received boolean default false)
returns public.intake_status language plpgsql security definer set search_path = '' as $$
declare
  i public.client_intakes;
begin
  if not public.is_trainer_of(p_client) then
    raise exception 'ไม่ใช่ลูกค้าของคุณ';
  end if;
  select * into i from public.client_intakes where client_id = p_client for update;
  if not found or i.status = 'draft' then
    raise exception 'ลูกค้ายังไม่ได้ส่งแบบประเมิน';
  end if;
  if i.screening_level = 'clearance' and i.clearance_received_at is null and not p_clearance_received then
    raise exception 'ต้องได้รับใบรับรองแพทย์ก่อนอนุมัติ';
  end if;
  update public.client_intakes
    set status = 'approved', approved_at = now(), approved_by = auth.uid(),
        clearance_received_at = case when i.screening_level = 'clearance' then coalesce(i.clearance_received_at, now()) else i.clearance_received_at end
    where client_id = p_client;
  return 'approved';
end $$;

-- ---------------------------------------------------------------------
-- STORAGE: medical-docs/{client_id}/... (private; client uploads, client + coach read)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('medical-docs', 'medical-docs', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

drop policy "media: client uploads to own folder" on storage.objects;
drop policy "media: client and trainer read" on storage.objects;
drop policy "media: client deletes own" on storage.objects;
create policy "media: client uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos', 'medical-docs')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "media: client and trainer read" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos', 'medical-docs')
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_trainer_of(public.try_uuid((storage.foldername(name))[1]))
    )
  );
create policy "media: client deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('form-videos', 'meal-photos', 'body-photos', 'medical-docs')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
