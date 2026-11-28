-- =====================================================================
-- One home for online and onsite clients
--   The client's assessment and PAR-Q+ are shared by every trainer who looks after them (the online coach reads them
--   under RLS as before; a gym trainer through the server, only while they have a paid pack together).
--   The meal plan: the online coach writes it while the client has an online package running; otherwise a trainer at
--   the gym the client has a paid pack with writes it (the other side reads it). Meal photos go to whoever writes it.
--   Supplements (over-the-counter only, as before) are one list for both sides: written by whoever writes the meal
--   plan, read by both, and so is the client's ticking.
--   The doctor's clearance asked for by PAR-Q+ can be recorded by either trainer (health_checks kind 'clearance').
-- Run after 20261127000000_exercise_library.sql. Safe to run twice.
-- =====================================================================

-- a trainer at the gym with a paid pack still running with this client (not suspended, approved)
create or replace function public.is_onsite_trainer_of(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.session_packs k
    join public.profiles t on t.id = k.trainer_id
    where k.trainer_id = auth.uid() and k.client_id = p_client and k.status = 'paid'
      and k.expires_on >= (now() at time zone 'Asia/Bangkok')::date and k.refunded_sessions < k.sessions
      and t.suspended_at is null and t.approved_at is not null
  );
$$;

-- an online coach is looking after the client with a package covering today (used inside the checks below only)
create or replace function public.has_online_coach(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.coaching_relationships r join public.profiles t on t.id = r.trainer_id
      where r.client_id = p_client and r.status = 'active' and t.suspended_at is null and t.approved_at is not null
    )
    and exists (
      select 1 from public.subscriptions s
      where s.client_id = p_client and s.status = 'active' and s.current_period_end > now()
    );
$$;
revoke execute on function public.has_online_coach(uuid) from public, anon, authenticated;

-- may the caller write this client's meal plan? the online coach always (as before); a gym trainer while no online
-- package is running
create or replace function public.can_plan_meals(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_trainer_of(p_client)
      or (public.is_onsite_trainer_of(p_client) and not public.has_online_coach(p_client));
$$;
revoke execute on function public.is_onsite_trainer_of(uuid) from public, anon;
revoke execute on function public.can_plan_meals(uuid) from public, anon;
grant execute on function public.is_onsite_trainer_of(uuid) to authenticated;
grant execute on function public.can_plan_meals(uuid) to authenticated;

-- ---- meal plans: both sides read, the planner writes ----
drop policy if exists "meal_plans: trainer reads" on public.meal_plans;
create policy "meal_plans: trainer reads" on public.meal_plans
  for select to authenticated using (public.is_trainer_of(client_id) or public.is_onsite_trainer_of(client_id));
drop policy if exists "meal_plans: trainer adds" on public.meal_plans;
create policy "meal_plans: trainer adds" on public.meal_plans
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.can_plan_meals(client_id));
drop policy if exists "meal_plans: trainer edits" on public.meal_plans;
create policy "meal_plans: trainer edits" on public.meal_plans
  for update to authenticated using (public.can_plan_meals(client_id)) with check (public.can_plan_meals(client_id));
drop policy if exists "meal_plans: trainer deletes" on public.meal_plans;
create policy "meal_plans: trainer deletes" on public.meal_plans
  for delete to authenticated using (public.can_plan_meals(client_id));

drop policy if exists "meals: trainer manages" on public.meals;
drop policy if exists "meals: trainer reads" on public.meals;
create policy "meals: trainer reads" on public.meals
  for select to authenticated using (public.is_trainer_of(client_id) or public.is_onsite_trainer_of(client_id));
drop policy if exists "meals: planner adds" on public.meals;
create policy "meals: planner adds" on public.meals
  for insert to authenticated with check (public.can_plan_meals(client_id));
drop policy if exists "meals: planner edits" on public.meals;
create policy "meals: planner edits" on public.meals
  for update to authenticated using (public.can_plan_meals(client_id)) with check (public.can_plan_meals(client_id));
drop policy if exists "meals: planner deletes" on public.meals;
create policy "meals: planner deletes" on public.meals
  for delete to authenticated using (public.can_plan_meals(client_id));

-- meal photos go to whoever writes the plan (the online coach keeps reading them, as before)
drop policy if exists "meal_logs: trainer reads" on public.meal_logs;
create policy "meal_logs: trainer reads" on public.meal_logs
  for select to authenticated using (public.can_plan_meals(client_id));
drop policy if exists "meal_logs: trainer gives feedback" on public.meal_logs;
create policy "meal_logs: trainer gives feedback" on public.meal_logs
  for update to authenticated using (public.can_plan_meals(client_id)) with check (public.can_plan_meals(client_id));

-- ---- supplements: one list for both sides (the supplements_otc_only check still refuses drugs and hormones) ----
drop policy if exists "supplements: trainer reads" on public.supplements;
create policy "supplements: trainer reads" on public.supplements
  for select to authenticated using (public.is_trainer_of(client_id) or public.is_onsite_trainer_of(client_id));
drop policy if exists "supplements: trainer adds" on public.supplements;
create policy "supplements: trainer adds" on public.supplements
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.can_plan_meals(client_id));
drop policy if exists "supplements: trainer edits" on public.supplements;
create policy "supplements: trainer edits" on public.supplements
  for update to authenticated using (public.can_plan_meals(client_id)) with check (public.can_plan_meals(client_id));
drop policy if exists "supplements: trainer deletes" on public.supplements;
create policy "supplements: trainer deletes" on public.supplements
  for delete to authenticated using (public.can_plan_meals(client_id));
drop policy if exists "supp_logs: trainer reads" on public.supplement_logs;
create policy "supp_logs: trainer reads" on public.supplement_logs
  for select to authenticated using (public.is_trainer_of(client_id) or public.is_onsite_trainer_of(client_id));

-- ---- the planner (either side) approves the assessment when the plan is ready ----
create or replace function public.approve_intake(p_client uuid, p_clearance_received boolean default false)
returns public.intake_status language plpgsql security definer set search_path = '' as $$
declare
  i public.client_intakes;
begin
  if not public.can_plan_meals(p_client) then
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

-- ---- the doctor's clearance in the health history ----
alter table public.health_checks drop constraint if exists health_checks_kind_check;
alter table public.health_checks add constraint health_checks_kind_check check (kind in ('done', 'update', 'confirm', 'ask', 'clearance'));
