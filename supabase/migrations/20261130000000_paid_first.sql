-- =====================================================================
-- Online coaching starts after the client buys a package
--   A client who joined a coach with the invite code but hasn't paid (or whose package has run out) gets no new
--   program or meal plan from the online coach, and can't send form checks. Chat stays open (questions before buying),
--   and so do the assessment and the client's own records. A trainer at the gym keeps planning meals while no online
--   package runs (README 6.26). Programs already sent stay where they are.
--   "Paid" = a paid package covering now or bought to start later (status 'active', period not over).
-- Run after 20261129000000_coach_profiles.sql. Safe to run twice.
-- =====================================================================

-- has this client paid for online coaching? Only the client, their coach or their gym trainer may ask.
create or replace function public.client_paid(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (p_client = (select auth.uid()) or public.is_trainer_of(p_client) or public.is_onsite_trainer_of(p_client))
    and exists (
      select 1 from public.subscriptions s
      where s.client_id = p_client and s.status = 'active' and s.current_period_end > now()
    );
$$;
revoke execute on function public.client_paid(uuid) from public, anon;
grant execute on function public.client_paid(uuid) to authenticated;

-- a new program: the coach of a client who has paid
drop policy if exists "programs: trainer adds" on public.programs;
create policy "programs: trainer adds" on public.programs
  for insert to authenticated with check (trainer_id = (select auth.uid()) and public.is_trainer_of(client_id) and public.client_paid(client_id));

-- meal plans and supplements (they follow can_plan_meals): the online coach once the client has paid;
-- a trainer at the gym while no online package runs (as before)
create or replace function public.can_plan_meals(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (public.is_trainer_of(p_client) and public.client_paid(p_client))
      or (public.is_onsite_trainer_of(p_client) and not public.has_online_coach(p_client));
$$;

-- reviewing the assessment doesn't wait for payment (the coach may read it before the client buys)
create or replace function public.approve_intake(p_client uuid, p_clearance_received boolean default false)
returns public.intake_status language plpgsql security definer set search_path = '' as $$
declare
  i public.client_intakes;
begin
  if not (public.is_trainer_of(p_client) or (public.is_onsite_trainer_of(p_client) and not public.has_online_coach(p_client))) then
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

-- a form check goes to the coach once the client has paid
drop policy if exists "form_checks: client submits" on public.form_checks;
create policy "form_checks: client submits" on public.form_checks
  for insert to authenticated with check (client_id = (select auth.uid()) and status = 'pending' and public.client_paid(client_id));
