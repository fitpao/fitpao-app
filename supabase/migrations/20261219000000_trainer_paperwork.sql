-- ============================================================================================================
-- 20261219000000_trainer_paperwork.sql (README 6.67): paperwork between a trainer and their clients.
--   1. signatures       an e-signature (strokes drawn with a finger), for a ที่ยิม session or a form
--                       onsite_sessions.signed_at: the client signed for the session (on the trainer's phone or their own)
--   2. client_forms     a trainer's form (lib/tool-forms.ts) sent to a client to fill in the app, optionally signed
--   3. trainer receipts the trainer's own receipts / tax invoices to their clients, numbered per trainer and year
-- Additive only: new tables, one new nullable column, new functions. Nothing existing changes meaning.
-- Writes go through the server (service key) after it checks who is who; the browser can only read its own rows.
-- Safe to run twice.
-- ============================================================================================================

-- ------------------------------------------------------------------ 1. signatures
create table if not exists public.signatures (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null check (subject in ('session', 'form')),
  subject_id  uuid not null,
  client_id   uuid not null references public.profiles (id) on delete cascade,
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  signer_name text not null check (length(btrim(signer_name)) between 1 and 120),
  -- the drawing as SVG path commands on a 600×200 box: "M12 34L13 35…" (nothing else, so it is safe to draw back)
  strokes     text not null check (length(strokes) between 20 and 40000 and strokes ~ '^([ML][0-9]{1,3} [0-9]{1,3})+$'),
  device      text not null check (device in ('client', 'trainer')),
  signed_at   timestamptz not null default now(),
  unique (subject, subject_id)
);
create index if not exists signatures_client_idx on public.signatures (client_id, signed_at desc);
create index if not exists signatures_trainer_idx on public.signatures (trainer_id, signed_at desc);
alter table public.signatures enable row level security;
drop policy if exists "signatures: parties read" on public.signatures;
create policy "signatures: parties read" on public.signatures for select to authenticated
  using (client_id = (select auth.uid()) or trainer_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.signatures from anon, authenticated;
grant select on public.signatures to authenticated;

alter table public.onsite_sessions add column if not exists signed_at timestamptz;

-- ------------------------------------------------------------------ 2. forms sent to clients
create table if not exists public.client_forms (
  id          uuid primary key default gen_random_uuid(),
  trainer_id  uuid not null references public.profiles (id) on delete cascade,
  client_id   uuid not null references public.profiles (id) on delete cascade,
  form_key    text not null check (form_key ~ '^[a-z0-9]{2,20}$'),
  title       text not null check (length(title) between 1 and 120),
  note        text check (length(note) <= 300),
  need_sign   boolean not null default true,
  status      text not null default 'sent' check (status in ('sent', 'done', 'canceled')),
  answers     jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 65536),
  filled_on   text check (filled_on in ('client', 'trainer')),
  sent_at     timestamptz not null default now(),
  done_at     timestamptz,
  canceled_at timestamptz,
  check ((status = 'done') = (done_at is not null))
);
create index if not exists client_forms_trainer_idx on public.client_forms (trainer_id, sent_at desc);
create index if not exists client_forms_client_idx on public.client_forms (client_id, sent_at desc);
-- one open copy of a form per client (sending it again reminds instead of piling up)
create unique index if not exists client_forms_one_open on public.client_forms (trainer_id, client_id, form_key) where status = 'sent';
alter table public.client_forms enable row level security;
drop policy if exists "client forms: parties read" on public.client_forms;
create policy "client forms: parties read" on public.client_forms for select to authenticated
  using (client_id = (select auth.uid()) or trainer_id = (select auth.uid()));
revoke all on public.client_forms from anon, authenticated;
grant select on public.client_forms to authenticated;

-- ------------------------------------------------------------------ 3. the trainer's own receipts / tax invoices
-- who the trainer is on paper (their own business details; a tax ID only if they have one)
create table if not exists public.trainer_tax_profiles (
  trainer_id     uuid primary key references public.profiles (id) on delete cascade,
  legal_name     text not null check (length(btrim(legal_name)) between 1 and 160),
  address        text not null check (length(btrim(address)) between 1 and 400),
  tax_id         text check (tax_id ~ '^[0-9]{13}$'),
  branch         text check (length(branch) <= 40),
  vat_registered boolean not null default false,
  updated_at     timestamptz not null default now(),
  check (not vat_registered or tax_id is not null)
);
alter table public.trainer_tax_profiles enable row level security;
drop policy if exists "tax profiles: trainer reads own" on public.trainer_tax_profiles;
create policy "tax profiles: trainer reads own" on public.trainer_tax_profiles for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.trainer_tax_profiles from anon, authenticated;
grant select on public.trainer_tax_profiles to authenticated;

create table if not exists public.trainer_receipts (
  id              uuid primary key default gen_random_uuid(),
  trainer_id      uuid not null references public.profiles (id) on delete cascade,
  client_id       uuid references public.profiles (id) on delete set null,
  doc_type        text not null check (doc_type in ('receipt', 'tax_invoice')),
  doc_no          text not null check (doc_no ~ '^(RC|TX)[0-9]{4}-[0-9]{4,6}$'),
  issued_on       date not null,
  seller          jsonb not null check (jsonb_typeof(seller) = 'object'),
  buyer_name      text not null check (length(btrim(buyer_name)) between 1 and 160),
  buyer_address   text check (length(buyer_address) <= 400),
  buyer_tax_id    text check (buyer_tax_id ~ '^[0-9]{13}$'),
  buyer_branch    text check (length(buyer_branch) <= 40),
  items           jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 20),
  subtotal_satang bigint not null check (subtotal_satang >= 0),
  vat_bps         integer not null default 0 check (vat_bps in (0, 700)),
  vat_satang      bigint not null default 0 check (vat_satang >= 0),
  total_satang    bigint not null check (total_satang > 0 and total_satang <= 10000000000),
  vat_included    boolean not null default true,
  paid_by         text not null default 'transfer' check (paid_by in ('cash', 'transfer', 'card', 'app', 'other')),
  note            text check (length(note) <= 300),
  status          text not null default 'issued' check (status in ('issued', 'void')),
  void_reason     text check (length(void_reason) <= 200),
  voided_at       timestamptz,
  created_at      timestamptz not null default now(),
  unique (trainer_id, doc_no),
  check (total_satang = subtotal_satang + vat_satang),
  check ((vat_bps = 0) = (vat_satang = 0) or total_satang < 15),
  -- a tax invoice only from a VAT-registered seller, with VAT on it
  check (doc_type <> 'tax_invoice' or (vat_bps = 700 and seller ? 'tax_id')),
  check ((status = 'void') = (voided_at is not null))
);
create index if not exists trainer_receipts_trainer_idx on public.trainer_receipts (trainer_id, issued_on desc, doc_no desc);
create index if not exists trainer_receipts_client_idx on public.trainer_receipts (client_id, issued_on desc) where client_id is not null;
alter table public.trainer_receipts enable row level security;
drop policy if exists "trainer receipts: parties read" on public.trainer_receipts;
create policy "trainer receipts: parties read" on public.trainer_receipts for select to authenticated
  using (trainer_id = (select auth.uid()) or client_id = (select auth.uid()) or public.my_role() = 'admin');
revoke all on public.trainer_receipts from anon, authenticated;
grant select on public.trainer_receipts to authenticated;

create table if not exists public.trainer_receipt_counters (
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  doc_type   text not null check (doc_type in ('receipt', 'tax_invoice')),
  year       integer not null check (year between 2000 and 2999),
  last_no    integer not null default 0 check (last_no >= 0),
  primary key (trainer_id, doc_type, year)
);
alter table public.trainer_receipt_counters enable row level security;
revoke all on public.trainer_receipt_counters from anon, authenticated;

-- the next number and the receipt in one go: numbers run without gaps per trainer, kind and year, even when two are issued at once
create or replace function public.issue_trainer_receipt(p_trainer uuid, p_doc_type text, p_issued_on date, p_row jsonb)
returns table (id uuid, doc_no text) language plpgsql security definer set search_path = '' as $$
declare
  v_year integer := extract(year from p_issued_on)::integer;
  v_no integer;
  v_doc text;
  v_id uuid;
begin
  if p_doc_type not in ('receipt', 'tax_invoice') then raise exception 'bad doc type'; end if;
  insert into public.trainer_receipt_counters as c (trainer_id, doc_type, year, last_no) values (p_trainer, p_doc_type, v_year, 1)
  on conflict (trainer_id, doc_type, year) do update set last_no = c.last_no + 1
  returning c.last_no into v_no;
  v_doc := (case when p_doc_type = 'tax_invoice' then 'TX' else 'RC' end) || v_year::text || '-' || lpad(v_no::text, 4, '0');
  insert into public.trainer_receipts (trainer_id, client_id, doc_type, doc_no, issued_on, seller, buyer_name, buyer_address, buyer_tax_id, buyer_branch,
    items, subtotal_satang, vat_bps, vat_satang, total_satang, vat_included, paid_by, note)
  values (p_trainer, nullif(p_row->>'client_id', '')::uuid, p_doc_type, v_doc, p_issued_on, p_row->'seller', p_row->>'buyer_name', nullif(p_row->>'buyer_address', ''),
    nullif(p_row->>'buyer_tax_id', ''), nullif(p_row->>'buyer_branch', ''), p_row->'items', (p_row->>'subtotal_satang')::bigint, (p_row->>'vat_bps')::integer,
    (p_row->>'vat_satang')::bigint, (p_row->>'total_satang')::bigint, coalesce((p_row->>'vat_included')::boolean, true), coalesce(p_row->>'paid_by', 'transfer'), nullif(p_row->>'note', ''))
  returning trainer_receipts.id into v_id;
  return query select v_id, v_doc;
end $$;
revoke execute on function public.issue_trainer_receipt(uuid, text, date, jsonb) from public, anon, authenticated;
grant execute on function public.issue_trainer_receipt(uuid, text, date, jsonb) to service_role;

-- a trainer's clients, now or before (online coaching or a paid ที่ยิม pack): who they may send forms and receipts to
create or replace function public.was_client_of(p_trainer uuid, p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coaching_relationships r where r.trainer_id = p_trainer and r.client_id = p_client)
      or exists (select 1 from public.session_packs k where k.trainer_id = p_trainer and k.client_id = p_client and k.status = 'paid');
$$;
revoke execute on function public.was_client_of(uuid, uuid) from public, anon, authenticated;
grant execute on function public.was_client_of(uuid, uuid) to service_role;
