-- =====================================================================
-- The client home's menu icons (README 6.61): one grid like a super-app (off, the default) or split into
-- ของฉัน / เทรนออนไลน์ / เทรนออนไซด์ (on). The admin turns it on or off at หลังบ้าน → สวิตช์ฟีเจอร์.
-- Before this is run the home shows the one grid (the switch reads as off). Run after 20261216000000_session_prep.sql. Safe to run twice.
-- =====================================================================
alter table public.feature_switches drop constraint if exists feature_switches_key_check;
alter table public.feature_switches add constraint feature_switches_key_check
  check (key in ('athlete', 'client_tour', 'coach_tour', 'onsite', 'find', 'gyms', 'quests', 'ads',
                 'wellness_physio', 'wellness_diet', 'wellness_massage', 'wellness_yoga', 'home_groups'));
insert into public.feature_switches (key, enabled) values ('home_groups', false)
on conflict (key) do nothing;
