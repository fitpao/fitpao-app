-- =====================================================================
-- Who plans the meals and supplements (README 6.43): one trainer at a time, so the online coach and the trainer at
-- the gym never write over each other. A client who trains with two different people picks; the trainer they pick
-- accepts first; the other side reads only. Without a pick: the online coach while a package runs, otherwise the
-- trainer at the gym who already writes the plan (or the newest pack's). A pick lapses by itself when that trainer's
-- package or pack ends.
-- Run after 20261207000000_gym_entry.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.meal_planner_picks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  trainer_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'declined', 'withdrawn', 'ended')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists meal_planner_one_pending on public.meal_planner_picks (client_id) where status = 'pending';
create unique index if not exists meal_planner_one_active on public.meal_planner_picks (client_id) where status = 'active';
create index if not exists meal_planner_trainer_idx on public.meal_planner_picks (trainer_id, status);
alter table public.meal_planner_picks enable row level security;
revoke all on public.meal_planner_picks from anon, authenticated;
grant select on public.meal_planner_picks to authenticated;

-- how this trainer trains this client right now: 'online' (a package running), 'gym' (a pack running), or null
create or replace function public.trains_with(p_trainer uuid, p_client uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when exists (
      select 1 from public.coaching_relationships r join public.profiles t on t.id = r.trainer_id
      where r.trainer_id = p_trainer and r.client_id = p_client and r.status = 'active' and t.suspended_at is null and t.approved_at is not null
    ) and exists (
      select 1 from public.subscriptions s where s.client_id = p_client and s.status = 'active' and s.current_period_end > now()
    ) then 'online'
    when exists (
      select 1 from public.session_packs k join public.profiles t on t.id = k.trainer_id
      where k.trainer_id = p_trainer and k.client_id = p_client and k.status = 'paid'
        and k.expires_on >= (now() at time zone 'Asia/Bangkok')::date and k.refunded_sessions < k.sessions
        and t.suspended_at is null and t.approved_at is not null
    ) then 'gym'
  end;
$$;
revoke execute on function public.trains_with(uuid, uuid) from public, anon, authenticated;

-- who writes the client's meal plan and supplements now (null: nobody may)
create or replace function public.meal_planner_of(p_client uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v uuid;
  today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  -- the client's pick, accepted, while that trainer still trains them
  select k.trainer_id into v from public.meal_planner_picks k
    where k.client_id = p_client and k.status = 'active' and public.trains_with(k.trainer_id, p_client) is not null limit 1;
  if v is not null then return v; end if;
  -- the online coach while a package runs
  select r.trainer_id into v from public.coaching_relationships r
    where r.client_id = p_client and r.status = 'active' and public.trains_with(r.trainer_id, p_client) = 'online' limit 1;
  if v is not null then return v; end if;
  -- a trainer at the gym: whoever writes the current (or last) plan, else the newest pack's
  select m.trainer_id into v from public.meal_plans m
    where m.client_id = p_client and public.trains_with(m.trainer_id, p_client) = 'gym'
    order by (m.start_date <= today and m.end_date >= today) desc, m.end_date desc limit 1;
  if v is not null then return v; end if;
  select k.trainer_id into v from public.session_packs k
    where k.client_id = p_client and public.trains_with(k.trainer_id, p_client) = 'gym'
    order by k.created_at desc limit 1;
  return v;
end $$;
revoke execute on function public.meal_planner_of(uuid) from public, anon, authenticated;

-- may the caller write this client's meal plan and supplements? only the one planner (the policies on meal_plans,
-- meals, supplements and meal photos all follow this)
create or replace function public.can_plan_meals(p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and public.meal_planner_of(p_client) = (select auth.uid());
$$;
revoke execute on function public.can_plan_meals(uuid) from public, anon;
grant execute on function public.can_plan_meals(uuid) to authenticated;

-- the online coach keeps seeing meal photos (and answering them) while the client has paid, whoever plans
drop policy if exists "meal_logs: trainer reads" on public.meal_logs;
create policy "meal_logs: trainer reads" on public.meal_logs
  for select to authenticated using (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.client_paid(client_id)));
drop policy if exists "meal_logs: trainer gives feedback" on public.meal_logs;
create policy "meal_logs: trainer gives feedback" on public.meal_logs
  for update to authenticated
  using (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.client_paid(client_id)))
  with check (public.can_plan_meals(client_id) or (public.is_trainer_of(client_id) and public.client_paid(client_id)));

-- who may see a client's pick: the client and the trainers who train them (the rows are written by the functions below)
drop policy if exists "meal_planner_picks: read" on public.meal_planner_picks;
create policy "meal_planner_picks: read" on public.meal_planner_picks
  for select to authenticated using (client_id = (select auth.uid()) or trainer_id = (select auth.uid()) or public.is_trainer_of(client_id) or public.is_onsite_trainer_of(client_id));

-- everything both sides show: who plans, the request waiting, and who the client may pick
create or replace function public.meal_planner_state(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  planner uuid;
  chosen boolean;
  pend record;
  out_choices jsonb;
begin
  if me is null or not (me = p_client or public.trains_with(me, p_client) is not null or public.is_trainer_of(p_client) or public.is_onsite_trainer_of(p_client)) then
    raise exception 'ไม่ใช่ลูกค้าของคุณ';
  end if;
  planner := public.meal_planner_of(p_client);
  chosen := exists (select 1 from public.meal_planner_picks k where k.client_id = p_client and k.status = 'active' and k.trainer_id = planner);
  select k.id, k.trainer_id, p.full_name into pend from public.meal_planner_picks k join public.profiles p on p.id = k.trainer_id
    where k.client_id = p_client and k.status = 'pending' limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'side', x.side) order by x.side desc, x.full_name), '[]'::jsonb) into out_choices
  from (
    select distinct p.id, p.full_name, public.trains_with(p.id, p_client) side
    from public.profiles p
    where p.id in (select r.trainer_id from public.coaching_relationships r where r.client_id = p_client and r.status = 'active'
                   union select k.trainer_id from public.session_packs k where k.client_id = p_client and k.status = 'paid')
      and public.trains_with(p.id, p_client) is not null
  ) x;
  return jsonb_build_object(
    'planner', case when planner is null then null else jsonb_build_object('id', planner, 'name', (select full_name from public.profiles where id = planner), 'side', public.trains_with(planner, p_client), 'chosen', chosen) end,
    'pending', case when pend.id is null then null else jsonb_build_object('id', pend.id, 'trainer_id', pend.trainer_id, 'name', pend.full_name, 'side', public.trains_with(pend.trainer_id, p_client)) end,
    'choices', out_choices
  );
end $$;
revoke execute on function public.meal_planner_state(uuid) from public, anon;
grant execute on function public.meal_planner_state(uuid) to authenticated;

-- the client asks another of their trainers to plan (a request still waiting is replaced)
create or replace function public.ask_meal_planner(p_trainer uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  v uuid;
begin
  if me is null or public.trains_with(p_trainer, me) is null then raise exception 'เลือกได้เฉพาะเทรนเนอร์ที่คุณมีแพ็กเกจหรือแพ็กเทรนอยู่'; end if;
  if public.meal_planner_of(me) = p_trainer then raise exception 'เทรนเนอร์คนนี้วางแผนให้คุณอยู่แล้ว'; end if;
  update public.meal_planner_picks set status = 'withdrawn', decided_at = now() where client_id = me and status = 'pending';
  insert into public.meal_planner_picks (client_id, trainer_id) values (me, p_trainer) returning id into v;
  return v;
end $$;
-- the client takes a waiting request back
create or replace function public.withdraw_meal_planner()
returns boolean language sql security definer set search_path = '' as $$
  with u as (update public.meal_planner_picks set status = 'withdrawn', decided_at = now() where client_id = (select auth.uid()) and status = 'pending' returning 1)
  select exists (select 1 from u);
$$;
-- the trainer answers: accepted → they plan from now on, the trainer before reads; returns who to tell
create or replace function public.answer_meal_planner(p_pick uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  k public.meal_planner_picks;
  before uuid;
begin
  select * into k from public.meal_planner_picks where id = p_pick for update;
  if not found or k.trainer_id is distinct from me or k.status <> 'pending' then raise exception 'ไม่มีคำขอนี้แล้ว'; end if;
  if p_accept and public.trains_with(me, k.client_id) is null then raise exception 'คุณไม่มีแพ็กเกจหรือแพ็กเทรนกับลูกค้าคนนี้แล้ว'; end if;
  before := public.meal_planner_of(k.client_id);
  if p_accept then
    update public.meal_planner_picks set status = 'ended', decided_at = now() where client_id = k.client_id and status = 'active';
  end if;
  update public.meal_planner_picks set status = case when p_accept then 'active' else 'declined' end, decided_at = now() where id = p_pick;
  return jsonb_build_object('client_id', k.client_id, 'before', case when p_accept and before is distinct from me then before end);
end $$;
revoke execute on function public.ask_meal_planner(uuid) from public, anon;
revoke execute on function public.withdraw_meal_planner() from public, anon;
revoke execute on function public.answer_meal_planner(uuid, boolean) from public, anon;
grant execute on function public.ask_meal_planner(uuid) to authenticated;
grant execute on function public.withdraw_meal_planner() to authenticated;
grant execute on function public.answer_meal_planner(uuid, boolean) to authenticated;
