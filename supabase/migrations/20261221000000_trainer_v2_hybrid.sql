-- ============================================================================================================
-- 20261221000000_trainer_v2_hybrid.sql (README 6.70): the Hybrid fee at the moment a client pays, behind trainer_v2.
-- Decisions (คุณ Max, 5 ธ.ค. 2569):
--   1. a pair whose origin is unknown when the client pays: the money is taken, the trainer's share is HELD (not
--      withdrawable) until an admin decides byo / marketplace; then the fee of that decision applies (resolve_review)
--   2. payment processing fees are paid by the trainer (gateway_fee_satang comes off the trainer's share; 0 for
--      bank transfer / QR, the gateway records its own when Beam goes live)
-- Additive: new nullable/defaulted columns, two new functions, use_quote and trainer_balance redefined (same results
-- for every row that has no quote, no hold and no gateway fee — i.e. everything before this). Safe to run twice.
-- Run after 20261220000000_trainer_v2_p0.sql.
-- ============================================================================================================

alter table public.payments add column if not exists quote_id uuid references public.order_quotes (id) on delete set null;
alter table public.payments add column if not exists held_for_review boolean not null default false;
alter table public.payments add column if not exists gateway_fee_satang bigint not null default 0;
alter table public.session_packs add column if not exists quote_id uuid references public.order_quotes (id) on delete set null;
alter table public.session_packs add column if not exists held_for_review boolean not null default false;
alter table public.session_packs add column if not exists gateway_fee_satang bigint not null default 0;
do $$ begin
  alter table public.payments add constraint payments_gateway_fee_ok check (gateway_fee_satang >= 0 and gateway_fee_satang <= amount_satang);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.session_packs add constraint session_packs_gateway_fee_ok check (gateway_fee_satang >= 0 and gateway_fee_satang <= total_satang);
exception when duplicate_object then null; end $$;
grant select (held_for_review, gateway_fee_satang) on public.payments to authenticated;
grant select (held_for_review, gateway_fee_satang) on public.session_packs to authenticated;

alter table public.fee_policy_versions add column if not exists gateway_fee_payer text not null default 'trainer';
do $$ begin
  alter table public.fee_policy_versions add constraint fee_policy_gateway_payer check (gateway_fee_payer in ('trainer', 'platform', 'client'));
exception when duplicate_object then null; end $$;

-- a quote is bound to its order at checkout (order_id set while it's fresh); paying later (a transfer approved days
-- after) uses that bound quote. Under the pair's lock: a "first" quote paid after another first/repeat of the same pair
-- becomes "repeat" (the lower fee: the client's price never changes). Idempotent per order.
create or replace function public.bind_quote(p_quote uuid, p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.order_quotes;
begin
  select * into q from public.order_quotes where id = p_quote for update;
  if not found then raise exception 'no quote'; end if;
  if q.order_id = p_order_id then return; end if;
  if q.order_id is not null then raise exception 'quote bound to another order'; end if;
  if q.expires_at < now() then raise exception 'quote_expired'; end if;
  update public.order_quotes set order_id = p_order_id where id = p_quote;
end $$;

create or replace function public.use_quote(p_quote uuid, p_order_id uuid)
returns public.order_quotes language plpgsql security definer set search_path = '' as $$
declare q public.order_quotes; pol public.fee_policy_versions;
begin
  select * into q from public.order_quotes where id = p_quote for update;
  if not found then raise exception 'no quote'; end if;
  if q.used_at is not null then
    if q.order_id = p_order_id then return q; end if;
    raise exception 'quote used by another order';
  end if;
  if q.order_id is not null and q.order_id <> p_order_id then raise exception 'quote bound to another order'; end if;
  if q.order_id is null and q.expires_at < now() then raise exception 'quote_expired'; end if;
  perform pg_advisory_xact_lock(hashtextextended(q.trainer_id::text || ':' || q.client_id::text, 1));
  if q.classification = 'marketplace_first' and exists (
       select 1 from public.order_quotes x where x.trainer_id = q.trainer_id and x.client_id = q.client_id and x.used_at is not null
          and x.classification in ('marketplace_first', 'marketplace_repeat')) then
    select * into pol from public.fee_policy_versions where id = q.policy_version_id;
    q.classification := 'marketplace_repeat'; q.fee_bps := pol.repeat_bps; q.fee_satang := (q.fee_base_satang * pol.repeat_bps + 5000) / 10000;
  end if;
  update public.order_quotes set order_id = p_order_id, used_at = now(), classification = q.classification, fee_bps = q.fee_bps, fee_satang = q.fee_satang
   where id = p_quote returning * into q;
  if q.fee_satang is not null then
    insert into public.fee_ledger (quote_id, trainer_id, entry, amount_satang) values (q.id, q.trainer_id, 'fee', q.fee_satang);
  end if;
  return q;
end $$;

-- the admin decided where a pair came from: every held order of the pair gets its fee (in the order they were paid,
-- so the first marketplace one is "first" and later ones "repeat"), the ledger gets the fee, the money is released
create or replace function public.resolve_review(p_trainer uuid, p_client uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare o text; pol public.fee_policy_versions; r record; bps integer; cls text; n integer := 0; seen_full boolean;
begin
  select origin into o from public.trainer_client_origins where trainer_id = p_trainer and client_id = p_client;
  if o is null or o not in ('byo', 'marketplace') then raise exception 'decide byo or marketplace first'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_trainer::text || ':' || p_client::text, 1));
  seen_full := exists (select 1 from public.order_quotes x where x.trainer_id = p_trainer and x.client_id = p_client and x.used_at is not null
                         and x.classification in ('marketplace_first', 'marketplace_repeat'));
  for r in select q.* from public.order_quotes q
            where q.trainer_id = p_trainer and q.client_id = p_client and q.classification = 'review' and q.used_at is not null
            order by q.used_at
  loop
    select * into pol from public.fee_policy_versions where id = r.policy_version_id;
    if o = 'byo' then cls := 'byo'; bps := pol.byo_bps;
    elsif r.trial then cls := 'marketplace_trial'; bps := pol.trial_bps;
    elsif seen_full then cls := 'marketplace_repeat'; bps := pol.repeat_bps;
    else cls := 'marketplace_first'; bps := pol.first_bps; seen_full := true;
    end if;
    update public.order_quotes set classification = cls, fee_bps = bps, fee_satang = (r.fee_base_satang * bps + 5000) / 10000 where id = r.id;
    insert into public.fee_ledger (quote_id, trainer_id, entry, amount_satang) values (r.id, r.trainer_id, 'fee', (r.fee_base_satang * bps + 5000) / 10000)
      on conflict do nothing;
    if r.order_kind = 'payment' then
      update public.payments set fee_pct = bps / 100.0, held_for_review = false where id = r.order_id and quote_id = r.id;
    else
      update public.session_packs set fee_pct = bps / 100.0, held_for_review = false where id = r.order_id and quote_id = r.id;
    end if;
    n := n + 1;
  end loop;
  insert into public.trainer_client_origin_events (trainer_id, client_id, kind, origin, detail) values (p_trainer, p_client, 'set', o, jsonb_build_object('resolved_orders', n));
  return n;
end $$;

revoke execute on function public.bind_quote(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.use_quote(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.resolve_review(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bind_quote(uuid, uuid), public.use_quote(uuid, uuid), public.resolve_review(uuid, uuid) to service_role;

-- the trainer's balance: a held order is never withdrawable; the processing fee (if any) comes off the trainer's share.
-- Rows without a hold or a gateway fee (all of them before this file) count exactly as before.
create or replace function public.trainer_balance(p_trainer uuid)
returns table (available bigint, pending bigint, processing bigint, paid_out bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select p.amount_satang - round(p.amount_satang * coalesce(p.fee_pct, 20) / 100.0)::bigint - p.gateway_fee_satang as net,
           p.paid_at + make_interval(days => coalesce(p.hold_days, 7)) <= now() and not p.held_for_review as cleared
    from public.payments p
    where p.trainer_id = p_trainer and p.status = 'succeeded' and p.paid_at is not null
    union all
    select x.part - round(x.part * x.fee_pct / 100.0)::bigint + x.travel - x.gateway_fee_satang,
           x.paid_at + make_interval(days => x.hold_days) <= now() and not x.held_for_review
             and not exists (select 1 from public.pack_requests r where r.pack_id = x.id and r.kind = 'refund' and r.status = 'pending')
    from (
      select y.id, y.gross - round(y.gross * y.refunded_sessions / y.sessions::numeric)::bigint as part, y.travel, y.fee_pct, y.hold_days, y.paid_at, y.held_for_review, y.gateway_fee_satang
      from (
        select k.id, (k.price_satang + k.subsidy_satang + k.voucher_off_satang)::bigint as gross, k.refunded_sessions, k.sessions,
               (k.travel_fee_satang * (k.sessions - k.refunded_sessions))::bigint as travel, k.fee_pct, k.hold_days, k.paid_at, k.held_for_review, k.gateway_fee_satang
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
