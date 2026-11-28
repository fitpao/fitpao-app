-- =====================================================================
-- Getting-started guides ("ทัวร์ลูกค้า" / "ทัวร์โค้ช"): 6 missions on the user's own account, with the next
-- button highlighted on the real pages. Each guide has its own feature switch, off until the admin turns it on.
--   feature_switches        two more keys: client_tour, coach_tour (start off: phase 2)
--   profiles.guide_hidden_at the user tapped "ซ่อน" on the guide (they can show it again from the account page)
--   set_guide_hidden(bool)  the only way to change that column (the caller's own row)
--   guide_state()           what the caller's missions need, read in one call (own data only)
-- Run after 20261114000000_feature_switches.sql. Safe to run twice.
-- =====================================================================

alter table public.feature_switches drop constraint if exists feature_switches_key_check;
alter table public.feature_switches add constraint feature_switches_key_check check (key in ('athlete', 'client_tour', 'coach_tour'));
insert into public.feature_switches (key, enabled) values ('client_tour', false), ('coach_tour', false) on conflict (key) do nothing;

alter table public.profiles add column if not exists guide_hidden_at timestamptz;

create or replace function public.set_guide_hidden(p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.profiles set guide_hidden_at = case when p_hidden then now() else null end where id = auth.uid();
end;
$$;
revoke all on function public.set_guide_hidden(boolean) from public, anon;
grant execute on function public.set_guide_hidden(boolean) to authenticated;

/**
 * Everything the caller's guide needs, about the caller only (client: own records; coach: own clients).
 * Booleans say which missions are done; the ids say where the next step is.
 */
create or replace function public.guide_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r text;
  out jsonb;
begin
  if me is null then return null; end if;
  select p.role::text into r from public.profiles p where p.id = me;
  if r = 'client' then
    select jsonb_build_object(
      'role', 'client',
      'hidden', (select p.guide_hidden_at is not null from public.profiles p where p.id = me),
      'coach', exists (select 1 from public.coaching_relationships cr where cr.client_id = me and cr.status = 'active'),
      'workouts', exists (select 1 from public.workouts w where w.client_id = me and not w.is_rest_day),
      'intake', exists (select 1 from public.client_intakes i where i.client_id = me and i.status <> 'draft'),
      'set', exists (select 1 from public.set_logs s where s.client_id = me),
      'checkin', exists (select 1 from public.workout_checkins c where c.client_id = me),
      'meal', exists (select 1 from public.meal_logs m where m.client_id = me),
      'form', exists (select 1 from public.form_checks f where f.client_id = me),
      'chat', exists (select 1 from public.messages m where m.sender_id = me)
    ) into out;
  elsif r = 'trainer' then
    with mine as (
      select cr.client_id, cr.started_at from public.coaching_relationships cr where cr.trainer_id = me and cr.status = 'active'
    )
    select jsonb_build_object(
      'role', 'trainer',
      'hidden', (select p.guide_hidden_at is not null from public.profiles p where p.id = me),
      'clients', (select count(*) from mine),
      'bank', exists (select 1 from public.trainer_bank_accounts b where b.trainer_id = me),
      'plan', exists (select 1 from public.programs pr where pr.trainer_id = me) or exists (select 1 from public.meal_plans mp where mp.trainer_id = me),
      'form', exists (select 1 from public.form_checks f join mine on mine.client_id = f.client_id where f.status = 'reviewed' and f.reviewed_at >= mine.started_at),
      'meal', exists (select 1 from public.meal_logs m join mine on mine.client_id = m.client_id where m.trainer_feedback is not null and m.feedback_at >= mine.started_at),
      'chat', exists (select 1 from public.messages m where m.sender_id = me),
      'first_client', (select mine.client_id from mine order by mine.started_at limit 1),
      'intake_client', (select i.client_id from public.client_intakes i join mine on mine.client_id = i.client_id
                        where i.status in ('submitted', 'clearance') order by i.submitted_at limit 1),
      'pending_form', (select f.id from public.form_checks f join mine on mine.client_id = f.client_id
                       where f.status = 'pending' order by f.created_at limit 1),
      'photo_client', (select m.client_id from public.meal_logs m join mine on mine.client_id = m.client_id
                       where m.trainer_feedback is null order by m.created_at desc limit 1)
    ) into out;
  else
    return null;
  end if;
  return out;
end;
$$;
revoke all on function public.guide_state() from public, anon;
grant execute on function public.guide_state() to authenticated;
