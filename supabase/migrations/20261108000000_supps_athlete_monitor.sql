-- =====================================================================
-- Phase B2–B4
--   supplements / supplement_logs   อาหารเสริมที่โค้ชแนะนำ (OTC เท่านั้น) + เช็กลิสต์ของลูกค้า
--   packages.tier, lab_results, bp_logs, med_entries, med_notes
--                                   แพ็กนักกีฬา: ผลเลือด ความดัน ยาที่ลูกค้าบันทึกเอง + คอมเมนต์โค้ช
--   flag_snoozes, copy_week(), update_workout_day()
--                                   แดชบอร์ดติดตามลูกค้า: ซ่อนงานที่จัดการแล้ว, คัดลอกสัปดาห์, แก้รายวัน
-- รันต่อจาก 20261107000000_intake.sql
-- =====================================================================

-- "today" in Thailand (the app's default time zone)
create or replace function public.th_today()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Bangkok')::date
$$;

-- =====================================================================
-- 1) SUPPLEMENTS
--    The coach may recommend over-the-counter supplements only. Prescription drugs, hormones,
--    anabolic steroids, SARMs, peptides and similar are refused here: a client records those
--    themselves (med_entries, below) and the coach can only comment.
-- =====================================================================
create or replace function public.is_restricted_substance(p text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* (
    'testosteron|เทสโทสเตอโรน|steroid|สเตียรอยด์|anabolic|อนาบอลิก|nandrolon|durabolin|trenbolon|\ytren\y|boldenon|equipoise'
    || '|oxandrolon|anavar|stanozolol|winstrol|dianabol|methandrostenolon|\ydbol\y|oxymetholon|anadrol|masteron|drostanolon'
    || '|primobolan|methenolon|turinabol|\ysarms?\y|ostarine|mk-?2866|ligandrol|lgd-?4033|rad-?140|testolone|yk-?11|cardarine'
    || '|gw-?501516|mk-?677|ibutamoren|clenbuterol|เคลนบู|\yclen\y|somatropin|growth hormone|\yhgh\y|โกรทฮอร์โมน|insulin|อินซูลิน'
    || '|bpc-?157|tb-?500|ipamorelin|cjc-?1295|\yghrp|\yigf|\yhcg\y|clomid|clomiphen|tamoxifen|nolvadex|anastrozol|arimidex'
    || '|letrozol|exemestan|aromasin|\ydnp\y|dinitrophenol|ephedrin|อีเฟดรีน|liothyronin|cytomel|levothyroxin|thyroxin|\yt3\y|\yt4\y'
    || '|semaglutid|ozempic|wegovy|tirzepatid|mounjaro|furosemid|lasix|spironolacton|hydrochlorothiazid|diuretic|ยาขับปัสสาวะ'
    || '|sibutramin|phentermin|ยาลดความอ้วน|hormone|ฮอร์โมน'
  )
$$;

create type public.supp_timing as enum ('wake', 'breakfast', 'pre', 'post', 'meal', 'bed');
create type public.supp_days as enum ('daily', 'training', 'rest');

create table public.supplements (
  id         uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  dose       text not null check (length(trim(dose)) between 1 and 60),
  timing     public.supp_timing not null,
  days       public.supp_days not null default 'daily',
  note       text check (length(note) <= 300),
  active     boolean not null default true,
  since      date not null default public.th_today(),
  stopped_on date,
  created_at timestamptz not null default now(),
  constraint supplements_otc_only check (not public.is_restricted_substance(name || ' ' || dose || ' ' || coalesce(note, '')))
);
create index supplements_client_idx on public.supplements (client_id, active);

-- stopping keeps the history; the stop date ends the adherence count
create or replace function public.supplements_stop_date()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.active is distinct from old.active then
    new.stopped_on := case when new.active then null else public.th_today() end;
  elsif tg_op = 'INSERT' then
    new.stopped_on := null;
  end if;
  return new;
end $$;
create trigger supplements_stop before insert or update on public.supplements
  for each row execute function public.supplements_stop_date();

create table public.supplement_logs (
  supplement_id uuid not null references public.supplements (id) on delete cascade,
  client_id     uuid not null references public.profiles (id) on delete cascade,
  log_date      date not null,
  taken_at      timestamptz not null default now(),
  primary key (supplement_id, log_date)
);
create index supplement_logs_client_idx on public.supplement_logs (client_id, log_date desc);

create or replace function public.owns_active_supplement(p_supp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.supplements s where s.id = p_supp and s.client_id = auth.uid() and s.active);
$$;

-- ticks: today or up to 7 days back, never before the coach added it
create or replace function public.supplement_logs_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_since date;
begin
  select since into v_since from public.supplements where id = new.supplement_id;
  if new.log_date > public.th_today() then
    raise exception 'บันทึกล่วงหน้าไม่ได้';
  end if;
  if new.log_date < public.th_today() - 7 or new.log_date < v_since then
    raise exception 'บันทึกย้อนหลังได้ไม่เกิน 7 วัน และไม่ก่อนวันที่โค้ชเพิ่มรายการ';
  end if;
  return new;
end $$;
create trigger supplement_logs_date before insert or update on public.supplement_logs
  for each row execute function public.supplement_logs_check();

alter table public.supplements     enable row level security;
alter table public.supplement_logs enable row level security;

create policy "supplements: client reads own" on public.supplements
  for select to authenticated using (client_id = (select auth.uid()));
create policy "supplements: trainer manages" on public.supplements
  for all to authenticated
  using (public.is_trainer_of(client_id))
  with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id));

create policy "supp_logs: client reads own" on public.supplement_logs
  for select to authenticated using (client_id = (select auth.uid()));
create policy "supp_logs: client ticks own" on public.supplement_logs
  for insert to authenticated
  with check (client_id = (select auth.uid()) and public.owns_active_supplement(supplement_id));
create policy "supp_logs: client unticks recent" on public.supplement_logs
  for delete to authenticated
  using (client_id = (select auth.uid()) and log_date >= public.th_today() - 7);
create policy "supp_logs: trainer reads" on public.supplement_logs
  for select to authenticated using (public.is_trainer_of(client_id));

revoke update on public.supplements from authenticated;
grant update (name, dose, timing, days, note, active) on public.supplements to authenticated;
revoke update on public.supplement_logs from authenticated;

-- =====================================================================
-- 2) ATHLETE PACKAGE
--    Health monitoring for athletes: blood tests, home blood pressure, and the prescriptions the
--    athlete records from their own doctor. The platform never suggests drugs or doses; the coach
--    reads these records and may only comment.
-- =====================================================================
alter table public.packages add column tier text not null default 'standard' check (tier in ('standard', 'athlete'));

insert into public.packages (name, duration_months, price_satang, description, features, sort_order, tier)
select v.name, v.months, v.price, v.descr, v.features, v.sort_order, 'athlete'
from (values
  ('นักกีฬา รายเดือน', 1, 590000, 'สำหรับนักกีฬาและผู้ที่เตรียมขึ้นเวที ดูแลสุขภาพใกล้ชิดกว่า',
     array['ทุกอย่างในแพ็กเกจทั่วไป', 'สุขภาพนักกีฬา: ผลเลือด ความดัน บันทึกยา', 'แจ้งเตือนเมื่อค่าเกินเกณฑ์', 'โค้ชรีวิวผลเลือดทุกครั้ง'], 11),
  ('นักกีฬา 3 เดือน', 3, 1590000, 'ช่วง Off-season หรือเตรียมแข่ง 12 สัปดาห์',
     array['ทุกอย่างในนักกีฬา รายเดือน', 'วางแผน Contest prep และ Peak week', 'Video call ทุก 2 สัปดาห์', 'ตรวจฟอร์มไม่จำกัด'], 12),
  ('นักกีฬา 6 เดือน', 6, 2990000, 'ดูแลต่อเนื่องทั้งฤดูกาล ตั้งแต่ Off-season ถึงวันแข่ง',
     array['ทุกอย่างในนักกีฬา 3 เดือน', 'วางแผนทั้งฤดูกาล', 'ตรวจท่าโพสบนเวที', 'ราคาต่อเดือนถูกที่สุด'], 13)
) as v(name, months, price, descr, features, sort_order)
where not exists (select 1 from public.packages where tier = 'athlete');

-- the signed-in client has an athlete package covering right now
create or replace function public.my_athlete_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s join public.packages p on p.id = s.package_id
    where s.client_id = auth.uid() and s.status = 'active' and p.tier = 'athlete'
      and s.current_period_start <= now() and s.current_period_end > now()
  );
$$;

create table public.lab_results (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles (id) on delete cascade,
  test_date  date not null,
  lab_name   text check (length(lab_name) <= 120),
  note       text check (length(note) <= 500),
  file_path  text,                         -- medical-docs/{client_id}/...
  hct   numeric(4, 1) check (hct > 0 and hct <= 80),
  hb    numeric(4, 1) check (hb > 0 and hb <= 30),
  tc    numeric(6, 1) check (tc > 0 and tc <= 1500),
  hdl   numeric(5, 1) check (hdl > 0 and hdl <= 300),
  ldl   numeric(6, 1) check (ldl > 0 and ldl <= 1000),
  tg    numeric(7, 1) check (tg > 0 and tg <= 10000),
  alt   numeric(7, 1) check (alt > 0 and alt <= 10000),
  ast   numeric(7, 1) check (ast > 0 and ast <= 10000),
  ggt   numeric(7, 1) check (ggt > 0 and ggt <= 10000),
  cr    numeric(5, 2) check (cr > 0 and cr <= 30),
  egfr  numeric(5, 1) check (egfr > 0 and egfr <= 200),
  fbs   numeric(6, 1) check (fbs > 0 and fbs <= 2000),
  a1c   numeric(4, 1) check (a1c > 0 and a1c <= 25),
  testo numeric(6, 1) check (testo > 0 and testo <= 5000),
  e2    numeric(6, 1) check (e2 > 0 and e2 <= 5000),
  psa   numeric(6, 2) check (psa >= 0 and psa <= 5000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(hct, hb, tc, hdl, ldl, tg, alt, ast, ggt, cr, egfr, fbs, a1c, testo, e2, psa) > 0)
);
create index lab_results_client_idx on public.lab_results (client_id, test_date desc);

create or replace function public.lab_results_check()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.test_date > public.th_today() or new.test_date < date '2000-01-01' then
    raise exception 'วันที่ตรวจต้องไม่เกินวันนี้';
  end if;
  if new.file_path is not null and split_part(new.file_path, '/', 1) <> new.client_id::text then
    raise exception 'ไฟล์ต้องอยู่ในโฟลเดอร์ของตัวเอง';
  end if;
  return new;
end $$;
create trigger lab_results_valid before insert or update on public.lab_results
  for each row execute function public.lab_results_check();

create table public.bp_logs (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles (id) on delete cascade,
  measured_at timestamptz not null default now(),
  sys         smallint not null check (sys between 60 and 260),
  dia         smallint not null check (dia between 30 and 160),
  pulse       smallint check (pulse between 25 and 250),
  note        text check (length(note) <= 300),
  created_at  timestamptz not null default now(),
  check (sys > dia)
);
create index bp_logs_client_idx on public.bp_logs (client_id, measured_at desc);

create or replace function public.bp_logs_check()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.measured_at > now() + interval '10 minutes' or new.measured_at < timestamptz '2000-01-01' then
    raise exception 'เวลาที่วัดต้องไม่เกินตอนนี้';
  end if;
  return new;
end $$;
create trigger bp_logs_valid before insert or update on public.bp_logs
  for each row execute function public.bp_logs_check();

-- what the athlete records from their own prescriptions (the coach can read, never write)
create table public.med_entries (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 120),
  dose       text check (length(dose) <= 120),           -- as written on the prescription
  frequency  text check (length(frequency) <= 120),
  route      text not null default 'oral' check (route in ('oral', 'injection', 'topical', 'other')),
  start_date date not null,
  end_date   date,
  prescriber text check (length(prescriber) <= 120),
  note       text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index med_entries_client_idx on public.med_entries (client_id, start_date desc);
create trigger med_entries_updated_at before update on public.med_entries
  for each row execute function public.set_updated_at();

-- coach comments (and client replies) on a medicine entry; ask = the coach wants the client to review it
create table public.med_notes (
  id          uuid primary key default gen_random_uuid(),
  med_id      uuid not null references public.med_entries (id) on delete cascade,
  client_id   uuid not null references public.profiles (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (length(trim(body)) between 1 and 1000),
  ask         boolean not null default false,
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create index med_notes_med_idx on public.med_notes (med_id, created_at);
create index med_notes_open_idx on public.med_notes (client_id) where ask and resolved_at is null;

-- client_id always comes from the medicine entry; only the coach can ask for a review
create or replace function public.med_notes_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select client_id into new.client_id from public.med_entries where id = new.med_id;
  if new.client_id is null then
    raise exception 'ไม่พบรายการยา';
  end if;
  if new.author_id = new.client_id then
    new.ask := false;
  end if;
  new.resolved_at := null;
  return new;
end $$;
create trigger med_notes_fill before insert on public.med_notes
  for each row execute function public.med_notes_fill();

-- the client replying to, or editing, an entry answers the coach's open questions on it
create or replace function public.med_resolve_asks(p_med uuid, p_client uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = p_client then
    update public.med_notes set resolved_at = now() where med_id = p_med and ask and resolved_at is null;
  end if;
end $$;
revoke execute on function public.med_resolve_asks(uuid, uuid) from public, anon, authenticated;

create or replace function public.med_notes_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.med_resolve_asks(new.med_id, new.client_id);
  return null;
end $$;
create trigger med_notes_reply after insert on public.med_notes
  for each row execute function public.med_notes_reply();

create or replace function public.med_entries_edit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.med_resolve_asks(new.id, new.client_id);
  return null;
end $$;
create trigger med_entries_edit after update on public.med_entries
  for each row execute function public.med_entries_edit();

alter table public.lab_results enable row level security;
alter table public.bp_logs     enable row level security;
alter table public.med_entries enable row level security;
alter table public.med_notes   enable row level security;

-- client: reads and fixes own records any time, adds new ones while the athlete package is active
create policy "labs: client reads own" on public.lab_results
  for select to authenticated using (client_id = (select auth.uid()));
create policy "labs: athlete adds" on public.lab_results
  for insert to authenticated with check (client_id = (select auth.uid()) and public.my_athlete_access());
create policy "labs: client edits own" on public.lab_results
  for update to authenticated using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));
create policy "labs: client deletes own" on public.lab_results
  for delete to authenticated using (client_id = (select auth.uid()));
create policy "labs: trainer reads" on public.lab_results
  for select to authenticated using (public.is_trainer_of(client_id));

create policy "bp: client reads own" on public.bp_logs
  for select to authenticated using (client_id = (select auth.uid()));
create policy "bp: athlete adds" on public.bp_logs
  for insert to authenticated with check (client_id = (select auth.uid()) and public.my_athlete_access());
create policy "bp: client deletes own" on public.bp_logs
  for delete to authenticated using (client_id = (select auth.uid()));
create policy "bp: trainer reads" on public.bp_logs
  for select to authenticated using (public.is_trainer_of(client_id));

create policy "meds: client reads own" on public.med_entries
  for select to authenticated using (client_id = (select auth.uid()));
create policy "meds: athlete adds" on public.med_entries
  for insert to authenticated with check (client_id = (select auth.uid()) and public.my_athlete_access());
create policy "meds: client edits own" on public.med_entries
  for update to authenticated using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));
create policy "meds: client deletes own" on public.med_entries
  for delete to authenticated using (client_id = (select auth.uid()));
create policy "meds: trainer reads" on public.med_entries
  for select to authenticated using (public.is_trainer_of(client_id));

create policy "med_notes: participants read" on public.med_notes
  for select to authenticated using (client_id = (select auth.uid()) or public.is_trainer_of(client_id));
create policy "med_notes: participants write" on public.med_notes
  for insert to authenticated
  with check (author_id = (select auth.uid()) and (client_id = (select auth.uid()) or public.is_trainer_of(client_id)));
create policy "med_notes: coach marks resolved" on public.med_notes
  for update to authenticated using (public.is_trainer_of(client_id)) with check (public.is_trainer_of(client_id));
create policy "med_notes: author deletes" on public.med_notes
  for delete to authenticated using (author_id = (select auth.uid()));

revoke update on public.bp_logs from authenticated;
revoke update on public.med_notes from authenticated;
grant update (resolved_at) on public.med_notes to authenticated;
revoke update on public.lab_results from authenticated;
grant update (test_date, lab_name, note, file_path, hct, hb, tc, hdl, ldl, tg, alt, ast, ggt, cr, egfr, fbs, a1c, testo, e2, psa)
  on public.lab_results to authenticated;
revoke update on public.med_entries from authenticated;
grant update (name, dose, frequency, route, start_date, end_date, prescriber, note) on public.med_entries to authenticated;

-- =====================================================================
-- 3) COACH MONITORING
-- =====================================================================
-- the coach marked a to-do as handled; it stays hidden until `until` (safety items are never hidden by the app)
create table public.flag_snoozes (
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z0-9-]{1,60}$'),
  until      date not null,
  created_at timestamptz not null default now(),
  primary key (trainer_id, client_id, kind)
);
alter table public.flag_snoozes enable row level security;
create policy "snoozes: coach manages own" on public.flag_snoozes
  for all to authenticated
  using (trainer_id = (select auth.uid()))
  with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id) and until <= public.th_today() + 14);

-- a day the client already logged (check-in or any set) is kept as it is
create or replace function public.workout_logged(p_workout uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workout_checkins c where c.workout_id = p_workout)
      or exists (select 1 from public.workout_exercises x join public.set_logs l on l.workout_exercise_id = x.id where x.workout_id = p_workout);
$$;

-- copy one week (Monday–Sunday) to a later week with a progression:
--   same   = as it was
--   plus   = barbell lifts +2.5 kg, anything lighter than 40 kg +1 kg
--   deload = weights −10% (rounded to 2.5 / 0.5 kg) and one set fewer (never below 2)
-- days in the target week the client already logged are kept; other planned days there are replaced
create or replace function public.copy_week(p_client uuid, p_from date, p_to date, p_progression text, p_title text, p_notes text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_program uuid;
  v_workout uuid;
  v_shift int := p_to - p_from;
  v_count int := 0;
  w record;
begin
  if not public.is_trainer_of(p_client) then
    raise exception 'ไม่ใช่ลูกค้าของคุณ';
  end if;
  if extract(isodow from p_from) <> 1 or extract(isodow from p_to) <> 1 or p_to <= p_from then
    raise exception 'เลือกสัปดาห์ปลายทางที่อยู่หลังสัปดาห์ต้นทาง (เริ่มวันจันทร์)';
  end if;
  if p_progression not in ('same', 'plus', 'deload') then
    raise exception 'รูปแบบการเพิ่มน้ำหนักไม่ถูกต้อง';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'กรุณาตั้งชื่อโปรแกรม';
  end if;
  if not exists (select 1 from public.workouts where client_id = p_client and scheduled_date between p_from and p_from + 6) then
    raise exception 'สัปดาห์ต้นทางยังไม่มีโปรแกรม';
  end if;

  delete from public.workouts x
  where x.client_id = p_client and x.scheduled_date between p_to and p_to + 6 and not public.workout_logged(x.id);
  delete from public.programs p
  where p.client_id = p_client and p.start_date <= p_to + 6 and p.end_date >= p_to
    and not exists (select 1 from public.workouts x where x.program_id = p.id);

  insert into public.programs (trainer_id, client_id, title, period, start_date, end_date, notes)
  values (auth.uid(), p_client, trim(p_title), 'weekly', p_to, p_to + 6, nullif(trim(coalesce(p_notes, '')), ''))
  returning id into v_program;

  for w in
    select * from public.workouts
    where client_id = p_client and scheduled_date between p_from and p_from + 6
    order by scheduled_date, position
  loop
    continue when exists (select 1 from public.workouts x where x.client_id = p_client and x.scheduled_date = w.scheduled_date + v_shift);
    insert into public.workouts (program_id, client_id, scheduled_date, title, notes, is_rest_day, position)
    values (v_program, p_client, w.scheduled_date + v_shift, w.title, w.notes, w.is_rest_day, w.position)
    returning id into v_workout;
    v_count := v_count + 1;
    insert into public.workout_exercises (workout_id, position, name, sets, reps, weight_kg, rest_seconds, tempo, notes)
    select v_workout, x.position, x.name,
      case when p_progression = 'deload' and x.sets > 2 then x.sets - 1 else x.sets end,
      x.reps,
      case
        when x.weight_kg is null or x.weight_kg = 0 then x.weight_kg
        when p_progression = 'plus' then x.weight_kg + case when x.weight_kg >= 40 then 2.5 else 1 end
        when p_progression = 'deload' then
          case when x.weight_kg >= 40 then round(x.weight_kg * 0.9 / 2.5) * 2.5 else greatest(0.5, round(x.weight_kg * 0.9 / 0.5) * 0.5) end
        else x.weight_kg
      end,
      x.rest_seconds, x.tempo, x.notes
    from public.workout_exercises x where x.workout_id = w.id order by x.position;
  end loop;

  if v_count = 0 then
    raise exception 'ลูกค้าบันทึกสัปดาห์ปลายทางครบทุกวันแล้ว';
  end if;
  return v_program;
end $$;

-- edit one planned day (title, notes, rest day, exercises) before the client logs it
-- payload: { workout_id, title, notes, is_rest_day, exercises: [{ name, sets, reps, weight_kg, rest_seconds, tempo, notes }] }
create or replace function public.update_workout_day(payload jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id   uuid := (payload ->> 'workout_id')::uuid;
  v_rest boolean := coalesce((payload ->> 'is_rest_day')::boolean, false);
  e record;
begin
  if not public.trains_workout(v_id) then
    raise exception 'ไม่พบวันฝึกนี้';
  end if;
  if public.workout_logged(v_id) then
    raise exception 'ลูกค้าบันทึกวันนี้แล้ว แก้ไขไม่ได้';
  end if;
  update public.workouts
    set title = coalesce(payload ->> 'title', ''), notes = nullif(payload ->> 'notes', ''), is_rest_day = v_rest
    where id = v_id;
  delete from public.workout_exercises where workout_id = v_id;
  if not v_rest then
    for e in select value as ex, ordinality as pos
             from jsonb_array_elements(coalesce(payload -> 'exercises', '[]'::jsonb)) with ordinality loop
      insert into public.workout_exercises (workout_id, position, name, sets, reps, weight_kg, rest_seconds, tempo, notes)
      values (
        v_id, e.pos, e.ex ->> 'name', (e.ex ->> 'sets')::int, e.ex ->> 'reps',
        nullif(e.ex ->> 'weight_kg', '')::numeric, nullif(e.ex ->> 'rest_seconds', '')::int,
        nullif(e.ex ->> 'tempo', ''), nullif(e.ex ->> 'notes', '')
      );
    end loop;
  end if;
  return v_id;
end $$;
