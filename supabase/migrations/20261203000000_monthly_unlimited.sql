-- =====================================================================
-- เทรนที่ยิมแบบเหมารายเดือน (ที่ยิมเท่านั้น) + อายุการใช้งานของแพ็กเป็นครั้ง
--   * A monthly plan (1/3/6 months by default; the admin adds, edits and prices plans at /admin/pricing) trains with
--     one trainer at one gym as many days as the client likes, one session a day, until the end of the plan.
--     Stored as a session_packs row with kind 'monthly' where `sessions` holds the number of MONTHS, so the money
--     already adds up everywhere: the trainer's part (paid in full after the rank's hold, like a pack), refunds by
--     month (refunded_sessions = refunded months), and the gym's part = its monthly entry fee × months.
--   * Gyms that charge an entry fee per session set a monthly entry fee (venue_monthly_satang) to sell monthly plans;
--     until they do, monthly plans aren't sold there. Gyms with no entry fee sell them with no fee.
--   * The trainer's monthly price: the admin's special price, else their own from the `ownFrom` rank, else the
--     standard monthly price of their rank (onsite_profiles.own_monthly / admin_monthly; price requests carry it).
--   * Packs by the session already expire (expires_on); how long is now the admin's to set (app setting).
-- Run after 20261202000000_online_prices.sql. Safe to run twice.
-- =====================================================================

-- ---------------------------------------------------------------- packs and offers: kind 'monthly'
do $$
declare c record;
begin
  for c in select conname, conrelid::regclass::text as tbl from pg_constraint
           where conrelid in ('public.session_packs'::regclass, 'public.session_offers'::regclass) and contype = 'c'
             and (pg_get_constraintdef(oid) like '%sessions = ANY%' or pg_get_constraintdef(oid) like '%kind = ANY%'
                  or pg_get_constraintdef(oid) like '%sessions IN%' or pg_get_constraintdef(oid) like '%kind IN%') loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

alter table public.session_packs drop constraint if exists session_packs_plan_check;
alter table public.session_packs add constraint session_packs_plan_check check (
  (kind in ('trial', 'pack') and sessions in (1, 10, 20))
  or (kind = 'monthly' and sessions between 1 and 12 and mode = 'gym' and travel_fee_satang = 0)
);

alter table public.session_offers add column if not exists kind text not null default 'pack';
alter table public.session_offers drop constraint if exists session_offers_plan_check;
alter table public.session_offers add constraint session_offers_plan_check check (
  (kind = 'pack' and sessions in (1, 10, 20))
  or (kind = 'monthly' and sessions between 1 and 12 and mode = 'gym')
);

-- the gym's monthly entry fee for monthly plans (null = monthly plans not sold at this gym while it charges per session)
alter table public.gyms add column if not exists venue_monthly_satang int check (venue_monthly_satang between 0 and 10000000);

-- the trainer's monthly price: their own (from ownFrom) and the admin's special one (from an approved request)
alter table public.onsite_profiles
  add column if not exists own_monthly   int check (own_monthly between 100 and 100000000),
  add column if not exists admin_monthly int check (admin_monthly between 100 and 100000000);

-- a price request may carry a monthly price too (the floor is checked by the server)
create or replace function public.price_ask_ok(p_owner uuid, c jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(c -> 'rate') <> 'number' or jsonb_typeof(c -> 'trial') <> 'number' then return false; end if;
  if (c ->> 'rate')::numeric not between 100 and 10000000 or (c ->> 'trial')::numeric < 100 or (c ->> 'trial')::numeric > (c ->> 'rate')::numeric then return false; end if;
  if (c ->> 'rate')::numeric <> trunc((c ->> 'rate')::numeric) or (c ->> 'trial')::numeric <> trunc((c ->> 'trial')::numeric) then return false; end if;
  if c ? 'monthly' and jsonb_typeof(c -> 'monthly') <> 'null' and not (
    jsonb_typeof(c -> 'monthly') = 'number' and (c ->> 'monthly')::numeric between 100 and 100000000 and (c ->> 'monthly')::numeric = trunc((c ->> 'monthly')::numeric)
  ) then return false; end if;
  return public.price_proof_ok(p_owner, c);
end $$;

-- ---------------------------------------------------------------- booking: a monthly plan, once a day until it ends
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
    select count(*) into used from public.onsite_sessions
     where pack_id = p_pack and status in ('booked', 'done', 'late_cancel', 'no_show_client');
    if used >= k.sessions - k.refunded_sessions then raise exception 'ใช้ครบทุกครั้งแล้ว'; end if;
  end if;
  if exists (select 1 from public.onsite_sessions s where s.status in ('booked', 'done')
             and (s.trainer_id = k.trainer_id or s.client_id = k.client_id)
             and s.starts_at > p_start - interval '60 minutes' and s.starts_at < p_start + interval '60 minutes') then
    raise exception 'ช่วงเวลานี้มีนัดอื่นแล้ว';
  end if;
  insert into public.onsite_sessions (pack_id, client_id, trainer_id, gym_id, starts_at, booked_by)
  values (k.id, k.client_id, k.trainer_id, k.gym_id, p_start, p_by)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.book_session(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.book_session(uuid, timestamptz, uuid) to service_role;
