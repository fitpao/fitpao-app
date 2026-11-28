-- =====================================================================
-- Wellness billing (README 6.47): stage 1 of the revenue model — the client pays the shop, ฟิตเป้า bills its fee
-- once a month. An invoice covers every visit marked done up to the end of the month that wasn't billed before
-- (so a visit closed late lands on the next invoice), and locks those visits: their price, fee and status can't
-- change while the invoice stands. Void releases them; paid is final.
-- Run after 20261210000000_wellness.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.wellness_invoices (
  id           uuid primary key default gen_random_uuid(),
  no           text not null unique check (no ~ '^WL-[0-9]{6}-[0-9]{4}$'),   -- WL-202611-0001
  provider_id  uuid not null references public.wellness_providers (id) on delete restrict,
  period_end   date not null,                                                -- the last day of the month billed
  visits       int not null check (visits > 0),
  sales_satang bigint not null check (sales_satang >= 0),                    -- what clients paid the shop
  fee_satang   bigint not null check (fee_satang >= 0),                      -- what the shop owes ฟิตเป้า
  due_on       date not null,
  status       text not null default 'issued' check (status in ('issued', 'paid', 'void')),
  issued_by    uuid references public.profiles (id) on delete set null,
  issued_at    timestamptz not null default now(),
  paid_at      timestamptz,
  paid_ref     text check (length(paid_ref) <= 100),
  void_reason  text check (length(void_reason) <= 200),
  check ((status = 'paid') = (paid_at is not null)),
  check (status <> 'void' or length(trim(coalesce(void_reason, ''))) >= 3)
);
create unique index if not exists wellness_invoice_one_a_month on public.wellness_invoices (provider_id, period_end) where status <> 'void';
create index if not exists wellness_invoices_provider_idx on public.wellness_invoices (provider_id, period_end desc);

alter table public.wellness_bookings add column if not exists invoice_id uuid references public.wellness_invoices (id) on delete set null;
create index if not exists wellness_bookings_unbilled_idx on public.wellness_bookings (provider_id, starts_at) where status = 'done' and invoice_id is null;
grant select (invoice_id) on public.wellness_bookings to authenticated;

-- a billed visit stays as billed (until its invoice is voided)
create or replace function public.wellness_booking_billed_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.invoice_id is not null and new.invoice_id is not distinct from old.invoice_id
     and (new.status, new.price_satang, new.fee_pct, new.provider_id, new.starts_at) is distinct from (old.status, old.price_satang, old.fee_pct, old.provider_id, old.starts_at) then
    raise exception 'นัดนี้ออกใบแจ้งหนี้แล้ว แก้ไม่ได้ (ยกเลิกใบแจ้งหนี้ก่อน)';
  end if;
  return new;
end $$;
drop trigger if exists wellness_booking_billed_guard on public.wellness_bookings;
create trigger wellness_booking_billed_guard before update on public.wellness_bookings
  for each row execute function public.wellness_booking_billed_guard();

-- an invoice's numbers never change; issued → paid or void only
create or replace function public.wellness_invoice_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.no, new.provider_id, new.period_end, new.visits, new.sales_satang, new.fee_satang, new.issued_at)
     is distinct from (old.no, old.provider_id, old.period_end, old.visits, old.sales_satang, old.fee_satang, old.issued_at) then
    raise exception 'ตัวเลขในใบแจ้งหนี้แก้ไม่ได้ (ยกเลิกแล้วออกใหม่)';
  end if;
  if old.status <> new.status and not (old.status = 'issued' and new.status in ('paid', 'void')) then
    raise exception 'เปลี่ยนสถานะใบแจ้งหนี้จาก % เป็น % ไม่ได้', old.status, new.status;
  end if;
  return new;
end $$;
drop trigger if exists wellness_invoice_guard on public.wellness_invoices;
create trigger wellness_invoice_guard before update on public.wellness_invoices
  for each row execute function public.wellness_invoice_guard();

-- issue the invoice for a month (the server calls it for an admin): every done visit up to the month's end not
-- billed yet; after the month is over; one live invoice per shop and month; numbered WL-YYYYMM-NNNN
create or replace function public.issue_wellness_invoice(p_provider uuid, p_month date, p_by uuid, p_due_days int default 15)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_n int; v_sales bigint; v_fee bigint; v_seq int; v_id uuid;
begin
  if v_end >= v_today then raise exception 'ออกใบแจ้งหนี้ของเดือนนี้ได้หลังสิ้นเดือน'; end if;
  if p_due_days not between 1 and 60 then raise exception 'กำหนดชำระ 1–60 วัน'; end if;
  perform 1 from public.wellness_providers where id = p_provider for update;
  if not found then raise exception 'ไม่พบผู้ให้บริการ'; end if;
  select count(*), coalesce(sum(price_satang), 0), coalesce(sum(round(price_satang * fee_pct / 100.0)), 0)
    into v_n, v_sales, v_fee
    from public.wellness_bookings
   where provider_id = p_provider and status = 'done' and invoice_id is null
     and (starts_at at time zone 'Asia/Bangkok')::date <= v_end;
  if v_n = 0 then raise exception 'ไม่มีนัดที่ต้องเรียกเก็บ'; end if;
  perform pg_advisory_xact_lock(hashtext('wellness_invoice_no'));
  select count(*) + 1 into v_seq from public.wellness_invoices where period_end = v_end;
  insert into public.wellness_invoices (no, provider_id, period_end, visits, sales_satang, fee_satang, due_on, issued_by)
  values ('WL-' || to_char(v_end, 'YYYYMM') || '-' || lpad(v_seq::text, 4, '0'), p_provider, v_end, v_n, v_sales, v_fee, v_today + p_due_days, p_by)
  returning id into v_id;
  update public.wellness_bookings set invoice_id = v_id
   where provider_id = p_provider and status = 'done' and invoice_id is null
     and (starts_at at time zone 'Asia/Bangkok')::date <= v_end;
  return v_id;
end $$;
revoke execute on function public.issue_wellness_invoice(uuid, date, uuid, int) from public, anon, authenticated;
grant execute on function public.issue_wellness_invoice(uuid, date, uuid, int) to service_role;

-- void an unpaid invoice (wrong numbers, a disputed visit): its visits go back to unbilled
create or replace function public.void_wellness_invoice(p_invoice uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.wellness_invoices set status = 'void', void_reason = trim(p_reason) where id = p_invoice and status = 'issued';
  if not found then raise exception 'ยกเลิกได้เฉพาะใบแจ้งหนี้ที่ยังไม่ชำระ'; end if;
  update public.wellness_bookings set invoice_id = null where invoice_id = p_invoice;
end $$;
revoke execute on function public.void_wellness_invoice(uuid, text) from public, anon, authenticated;
grant execute on function public.void_wellness_invoice(uuid, text) to service_role;

alter table public.wellness_invoices enable row level security;
drop policy if exists "wellness_invoices: the shop reads its own" on public.wellness_invoices;
create policy "wellness_invoices: the shop reads its own" on public.wellness_invoices for select to authenticated
  using (exists (select 1 from public.wellness_providers p where p.id = provider_id and p.owner_id = (select auth.uid())));
revoke all on public.wellness_invoices from anon, authenticated;
grant select on public.wellness_invoices to authenticated;
grant select, insert, update on public.wellness_invoices to service_role;
