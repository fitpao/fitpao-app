-- =====================================================================
-- เข้ายิมกับเทรนเนอร์ (README 6.39): one price for everyone, and the gym earns from every trainer who brings clients
--   * A partner gym's entry for a client with a trainer IS its day pass (the cheapest active "day" product). It is
--     kept in gyms.venue_fee_satang by a trigger on gym_products, so the gym no longer sets a separate, cheaper entry.
--     Clients who are the gym's members (an active membership bought in the app) pay nothing more (the app checks).
--   * A monthly plan at a partner gym comes with the gym's membership for the months (its own member price): the
--     pack carries member_fee_satang, and when it is paid the server issues a real membership order (a card the counter
--     scans, paid to the gym like any membership; refunded with the pack if the client changes their mind in time).
--   * An outside trainer without a card at the gym (membership, or the gym's trainer pass when it asks for one) pays
--     the gym's day pass for each session there, taken from their pay: onsite_sessions.trainer_entry_satang, worked
--     out when the session is booked (and cleared if they buy a card or the gym makes them one of its own).
--   * gym_trainers: the gym's own trainers (เทรนเนอร์ประจำยิม), chosen by the gym; they pay no entry, and may teach
--     there even when the gym takes no outside trainers.
-- Run after 20261206000000_plan_prices.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- the day pass is the entry
create or replace function public.gym_day_pass(p_gym uuid)
returns int language sql stable security definer set search_path = '' as $$
  select least(coalesce(min(p.price_satang), 0), 1000000)::int from public.gym_products p
   where p.gym_id = p_gym and p.kind = 'day' and p.active and p.entries = 1
$$;
revoke execute on function public.gym_day_pass(uuid) from public, anon, authenticated;
grant execute on function public.gym_day_pass(uuid) to service_role;

create or replace function public.gym_day_pass_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.gyms g set venue_fee_satang = public.gym_day_pass(g.id)
   where g.id in (coalesce(new.gym_id, old.gym_id), coalesce(old.gym_id, new.gym_id));
  return null;
end $$;
revoke execute on function public.gym_day_pass_sync() from public, anon, authenticated;
drop trigger if exists gym_products_day_pass on public.gym_products;
create trigger gym_products_day_pass after insert or update or delete on public.gym_products
  for each row execute function public.gym_day_pass_sync();
-- every gym now: its day pass (0 until it sells one)
update public.gyms g set venue_fee_satang = public.gym_day_pass(g.id) where g.venue_fee_satang is distinct from public.gym_day_pass(g.id);

-- ---------------------------------------------------------------- the gym's own trainers
create table if not exists public.gym_trainers (
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  added_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (gym_id, trainer_id)
);
create index if not exists gym_trainers_trainer_idx on public.gym_trainers (trainer_id);
alter table public.gym_trainers enable row level security;
drop policy if exists "gym trainers: staff read own gym" on public.gym_trainers;
create policy "gym trainers: staff read own gym" on public.gym_trainers for select to authenticated using (public.is_gym_staff(gym_id));
drop policy if exists "gym trainers: trainer reads own" on public.gym_trainers;
create policy "gym trainers: trainer reads own" on public.gym_trainers for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.gym_trainers from public, anon, authenticated;
grant select (gym_id, trainer_id, created_at) on public.gym_trainers to authenticated;
grant select, insert, update, delete on public.gym_trainers to service_role;

-- ---------------------------------------------------------------- what an outside trainer pays per session
alter table public.onsite_sessions add column if not exists trainer_entry_satang int not null default 0;
alter table public.onsite_sessions drop constraint if exists onsite_sessions_trainer_entry_check;
alter table public.onsite_sessions add constraint onsite_sessions_trainer_entry_check check (trainer_entry_satang between 0 and 1000000);
grant select (trainer_entry_satang) on public.onsite_sessions to authenticated;

/** the day pass this trainer pays for a session at this gym on that day: 0 at a gym that doesn't sell in the app,
 *  for the gym's own trainers, and for a trainer with a card there (a membership, or the trainer pass it asks for) */
create or replace function public.trainer_entry_fee(p_trainer uuid, p_gym uuid, p_day date)
returns int language sql stable security definer set search_path = '' as $$
  select case
    when g.id is null or not g.partner or g.paused then 0
    when exists (select 1 from public.gym_trainers t where t.gym_id = g.id and t.trainer_id = p_trainer) then 0
    when exists (select 1 from public.gym_orders o
                  where o.gym_id = g.id and o.buyer_id = p_trainer and o.status = 'paid'
                    and o.starts_on <= p_day and o.ends_on >= p_day
                    and (o.kind = 'trainer' or (o.kind = 'member' and g.trainer_policy <> 'pass'))) then 0
    else g.venue_fee_satang
  end
  from (select 1) one left join public.gyms g on g.id = p_gym
$$;
revoke execute on function public.trainer_entry_fee(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.trainer_entry_fee(uuid, uuid, date) to service_role;

-- ---------------------------------------------------------------- a monthly plan's membership
alter table public.session_packs
  add column if not exists member_fee_satang int not null default 0,
  add column if not exists member_order_id   uuid references public.gym_orders (id) on delete set null;
alter table public.session_packs drop constraint if exists session_packs_member_fee_check;
alter table public.session_packs add constraint session_packs_member_fee_check check (member_fee_satang between 0 and 10000000 and (member_fee_satang = 0 or kind = 'monthly'));
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.session_packs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%total_satang = %' loop
    execute format('alter table public.session_packs drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.session_packs add constraint session_packs_total_check
  check (total_satang = price_satang + (venue_fee_satang + travel_fee_satang) * sessions + member_fee_satang);
grant select (member_fee_satang, member_order_id) on public.session_packs to authenticated;

-- ---------------------------------------------------------------- booking: the trainer's entry is worked out here
create or replace function public.book_session(p_pack uuid, p_start timestamptz, p_by uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k    public.session_packs;
  used int;
  v_id uuid;
  v_day date := (p_start at time zone 'Asia/Bangkok')::date;
begin
  select * into k from public.session_packs where id = p_pack for update;
  if not found or k.status <> 'paid' then raise exception 'แพ็กนี้ใช้จองไม่ได้'; end if;
  if exists (select 1 from public.pack_requests r where r.pack_id = p_pack and r.kind = 'refund' and r.status = 'pending') then
    raise exception 'แพ็กนี้รอคืนเงินอยู่ จองไม่ได้';
  end if;
  perform pg_advisory_xact_lock(hashtext('onsite:' || k.trainer_id::text));
  perform pg_advisory_xact_lock(hashtext('onsite:' || k.client_id::text));
  if k.kind = 'monthly' then
    if k.expires_on is null or v_day > k.expires_on then raise exception 'เลยวันหมดอายุของแพ็กเหมา'; end if;
    if k.refunded_sessions >= k.sessions then raise exception 'แพ็กนี้คืนเงินแล้ว'; end if;
    if exists (select 1 from public.onsite_sessions s where s.pack_id = p_pack
               and s.status in ('booked', 'done', 'late_cancel', 'no_show_client')
               and (s.starts_at at time zone 'Asia/Bangkok')::date = v_day) then
      raise exception 'แพ็กเหมาเทรนได้วันละ 1 ครั้ง';
    end if;
  else
    if k.expires_on is not null and v_day > k.expires_on then raise exception 'เลยวันหมดอายุของแพ็ก'; end if;
    select count(*) into used from public.onsite_sessions
     where pack_id = p_pack and status in ('booked', 'done', 'late_cancel', 'no_show_client');
    if used >= k.sessions - k.refunded_sessions then raise exception 'ใช้ครบทุกครั้งแล้ว'; end if;
  end if;
  if exists (select 1 from public.onsite_sessions s where s.status in ('booked', 'done')
             and (s.trainer_id = k.trainer_id or s.client_id = k.client_id)
             and s.starts_at > p_start - interval '60 minutes' and s.starts_at < p_start + interval '60 minutes') then
    raise exception 'ช่วงเวลานี้มีนัดอื่นแล้ว';
  end if;
  insert into public.onsite_sessions (pack_id, client_id, trainer_id, gym_id, starts_at, booked_by, trainer_entry_satang)
  values (k.id, k.client_id, k.trainer_id, k.gym_id, p_start, p_by,
          case when k.gym_id is null then 0 else public.trainer_entry_fee(k.trainer_id, k.gym_id, v_day) end)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.book_session(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.book_session(uuid, timestamptz, uuid) to service_role;

-- ---------------------------------------------------------------- money
-- the trainer: the day passes of sessions held (or counted) come off what's withdrawable; booked ones off what's pending
create or replace function public.trainer_balance(p_trainer uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select p.amount_satang - round(p.amount_satang * coalesce(p.fee_pct, 20) / 100.0)::bigint as net,
           p.paid_at + make_interval(days => coalesce(p.hold_days, 7)) <= now() as cleared
    from public.payments p
    where p.trainer_id = p_trainer and p.status = 'succeeded' and p.paid_at is not null
    union all
    select x.part - round(x.part * x.fee_pct / 100.0)::bigint + x.travel,
           x.paid_at + make_interval(days => x.hold_days) <= now()
             and not exists (select 1 from public.pack_requests r where r.pack_id = x.id and r.kind = 'refund' and r.status = 'pending')
    from (
      select y.id, y.gross - round(y.gross * y.refunded_sessions / y.sessions::numeric)::bigint as part, y.travel, y.fee_pct, y.hold_days, y.paid_at
      from (
        select k.id, (k.price_satang + k.subsidy_satang + k.voucher_off_satang)::bigint as gross, k.refunded_sessions, k.sessions,
               (k.travel_fee_satang * (k.sessions - k.refunded_sessions))::bigint as travel, k.fee_pct, k.hold_days, k.paid_at
        from public.session_packs k where k.trainer_id = p_trainer and k.status = 'paid'
      ) y
    ) x
    union all
    select -s.trainer_entry_satang::bigint, s.status <> 'booked'
    from public.onsite_sessions s
    where s.trainer_id = p_trainer and s.trainer_entry_satang > 0 and s.status in ('booked', 'done', 'late_cancel', 'no_show_client')
  ), o as (
    select status, amount_satang from public.payouts where trainer_id = p_trainer and status <> 'failed'
  )
  select
    greatest(0, coalesce((select sum(net) from e where cleared), 0) - coalesce((select sum(amount_satang) from o), 0))::bigint,
    coalesce((select sum(net) from e where not cleared), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'processing'), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'paid'), 0)::bigint;
$$;
revoke execute on function public.trainer_balance(uuid) from public, anon, authenticated;

-- the gym: + outside trainers' day passes (after the gym's hold from the session), and a monthly plan's membership
-- waits while a refund of that plan waits
create or replace function public.gym_balance(p_gym uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select x.gross - round(x.gross * x.fee_pct / 100.0)::bigint as net, x.cleared
    from (
      select (o.price_satang + o.subsidy_satang + o.voucher_off_satang)::bigint as gross, o.fee_pct,
             o.paid_at + make_interval(days => o.hold_days) <= now()
               and not exists (select 1 from public.pack_requests r
                                where o.provider = 'onsite_pack' and r.pack_id::text = o.provider_ref and r.kind = 'refund' and r.status = 'pending') as cleared
      from public.gym_orders o where o.gym_id = p_gym and o.status = 'paid'
    ) x
    union all
    select x.part - round(x.part * x.gym_fee_pct / 100.0)::bigint,
           x.paid_at + make_interval(days => x.gym_hold_days) <= now()
             and not exists (select 1 from public.pack_requests r where r.pack_id = x.id and r.kind = 'refund' and r.status = 'pending')
    from (
      select k.id, (k.venue_fee_satang * (k.sessions - k.refunded_sessions))::bigint as part, k.gym_fee_pct, k.gym_hold_days, k.paid_at
      from public.session_packs k where k.gym_id = p_gym and k.status = 'paid' and k.venue_fee_satang > 0
    ) x
    union all
    select s.trainer_entry_satang - round(s.trainer_entry_satang * k.gym_fee_pct / 100.0)::bigint,
           s.status <> 'booked' and s.starts_at + make_interval(days => k.gym_hold_days) <= now()
    from public.onsite_sessions s join public.session_packs k on k.id = s.pack_id
    where s.gym_id = p_gym and s.trainer_entry_satang > 0 and s.status in ('booked', 'done', 'late_cancel', 'no_show_client')
  ), o as (
    select status, amount_satang from public.payouts where gym_id = p_gym and status <> 'failed'
  )
  select
    greatest(0, coalesce((select sum(net) from e where cleared), 0) - coalesce((select sum(amount_satang) from o), 0))::bigint,
    coalesce((select sum(net) from e where not cleared), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'processing'), 0)::bigint,
    coalesce((select sum(amount_satang) from o where status = 'paid'), 0)::bigint;
$$;
revoke execute on function public.gym_balance(uuid) from public, anon, authenticated;
