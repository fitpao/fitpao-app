-- =====================================================================
-- คำร้องของลูกค้าเรื่องแพ็กเทรนที่ยิม (README 6.35)
--   * extend: ป่วย/บาดเจ็บ/อื่นๆ ขอขยายเวลาใช้แพ็ก แนบใบรับรองแพทย์ได้ (ไฟล์ใน medical-docs โฟลเดอร์ของลูกค้า)
--             แอดมินอนุมัติ (ให้เต็มหรือน้อยกว่าที่ขอ) หรือไม่อนุมัติ เทรนเนอร์ได้แจ้งแค่วันหมดอายุใหม่ ไม่เห็นเหตุผลหรือไฟล์
--   * refund: เปลี่ยนใจ คืนเต็มได้ภายในวันที่แอดมินตั้ง (เริ่มต้น 7 วันหลังจ่าย) ถ้ายังไม่ได้เทรนเลย
--             ระหว่างรอแอดมินคืนเงิน แพ็กนี้จองไม่ได้ (นัดที่จองไว้ถูกยกเลิกตอนยื่น)
-- The app writes with the server key after its checks; clients read their own rows; trainers read nothing here.
-- Run after 20261203000000_monthly_unlimited.sql. Safe to run twice.
-- =====================================================================

-- files: [{ name, path }] — at most 3, each in the client's own folder
create or replace function public.pack_files_ok(p_owner uuid, f jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(f) = 'array' and jsonb_array_length(f) <= 3 and not exists (
    select 1 from jsonb_array_elements(f) x
     where jsonb_typeof(x) <> 'object'
        or jsonb_typeof(x -> 'path') <> 'string'
        or (x ->> 'path') not like p_owner::text || '/%'
        or (x ->> 'path') like '%..%'
        or length(x ->> 'path') > 200
        or length(coalesce(x ->> 'name', '')) > 120
  )
$$;

create table if not exists public.pack_requests (
  id            uuid primary key default gen_random_uuid(),
  pack_id       uuid not null references public.session_packs(id) on delete cascade,
  client_id     uuid not null references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('extend', 'refund')),
  reason        text not null check (reason in ('sick', 'injury', 'other', 'changed_mind')),
  days          int check (days between 1 and 90),
  note          text check (length(note) <= 500),
  files         jsonb not null default '[]'::jsonb,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  granted_days  int check (granted_days between 1 and 180),
  decision_note text check (length(decision_note) <= 300),
  decided_by    uuid references public.profiles(id) on delete set null,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint pack_requests_shape check (
    (kind = 'extend' and days is not null and reason in ('sick', 'injury', 'other'))
    or (kind = 'refund' and days is null and reason = 'changed_mind' and files = '[]'::jsonb)
  ),
  constraint pack_requests_files check (public.pack_files_ok(client_id, files)),
  constraint pack_requests_granted check (granted_days is null or (kind = 'extend' and status = 'approved'))
);
create index if not exists pack_requests_client on public.pack_requests (client_id, created_at desc);
create index if not exists pack_requests_pending on public.pack_requests (created_at) where status = 'pending';
-- one waiting request per pack at a time
create unique index if not exists pack_requests_one_pending on public.pack_requests (pack_id) where status = 'pending';

alter table public.pack_requests enable row level security;
drop policy if exists "pack requests: client reads own" on public.pack_requests;
create policy "pack requests: client reads own" on public.pack_requests for select to authenticated using (client_id = (select auth.uid()));
revoke all on public.pack_requests from public, anon, authenticated;
grant select on public.pack_requests to authenticated;
grant select, insert, update, delete on public.pack_requests to service_role;

-- ---------------------------------------------------------------- booking: not while a refund is waiting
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
  insert into public.onsite_sessions (pack_id, client_id, trainer_id, gym_id, starts_at, booked_by)
  values (k.id, k.client_id, k.trainer_id, k.gym_id, p_start, p_by)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.book_session(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.book_session(uuid, timestamptz, uuid) to service_role;

-- ---------------------------------------------------------------- money: a pack waiting for its refund isn't withdrawable
-- (its hold is at least the cooling-off days, set by the app at payment; this covers the days the admin takes to refund)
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

create or replace function public.gym_balance(p_gym uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select x.gross - round(x.gross * x.fee_pct / 100.0)::bigint as net, x.cleared
    from (
      select (o.price_satang + o.subsidy_satang + o.voucher_off_satang)::bigint as gross, o.fee_pct,
             o.paid_at + make_interval(days => o.hold_days) <= now() as cleared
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
