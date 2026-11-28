-- =====================================================================
-- ราคาของเทรนเนอร์รายแพ็ก (README 6.37): ตารางปรับราคาเรียงตามแพ็ก แก้ได้ทุกแพ็ก
--   แพ็กเป็นครั้ง (p10 p20 p30 …) และเหมารายเดือน (m1 m3 m6 …) มีราคาของตัวเองได้ทีละแพ็ก
--   (ราคาต่อครั้งและราคาทดลองยังอยู่ที่ onsite_profiles เหมือนเดิม) แพ็กที่ไม่ได้ตั้ง = คิดจากราคาต่อครั้ง/ต่อเดือนเหมือนเดิม
--   source 'admin' = อนุมัติจากคำขอ, 'own' = ระดับที่แอดมินให้ตั้งราคาเองได้ (ใช้เฉพาะตอนระดับยังถึง)
--   คำขอปรับราคา (coach_profile_requests kind 'price') ใส่ plans: { "p10": 1200000, "m3": 3000000 } มาได้
-- Run after 20261205000000_pack_sizes.sql. Safe to run twice.
-- =====================================================================
create table if not exists public.onsite_plan_prices (
  trainer_id    uuid not null references public.profiles(id) on delete cascade,
  plan          text not null check (plan ~ '^(p([2-9]|[1-9][0-9]|100)|m([1-9]|1[0-2]))$'),
  price_satang  int not null check (price_satang between 100 and 100000000),
  source        text not null check (source in ('admin', 'own')),
  updated_at    timestamptz not null default now(),
  primary key (trainer_id, plan)
);
alter table public.onsite_plan_prices enable row level security;
drop policy if exists "plan prices: trainer reads own" on public.onsite_plan_prices;
create policy "plan prices: trainer reads own" on public.onsite_plan_prices for select to authenticated using (trainer_id = (select auth.uid()));
revoke all on public.onsite_plan_prices from public, anon, authenticated;
grant select on public.onsite_plan_prices to authenticated;
grant select, insert, update, delete on public.onsite_plan_prices to service_role;

-- a price request may carry pack prices (plans) and the list of what was asked (fields); floors are the server's
create or replace function public.price_ask_ok(p_owner uuid, c jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(c -> 'rate') <> 'number' or jsonb_typeof(c -> 'trial') <> 'number' then return false; end if;
  if (c ->> 'rate')::numeric not between 100 and 10000000 or (c ->> 'trial')::numeric < 100 or (c ->> 'trial')::numeric > (c ->> 'rate')::numeric then return false; end if;
  if (c ->> 'rate')::numeric <> trunc((c ->> 'rate')::numeric) or (c ->> 'trial')::numeric <> trunc((c ->> 'trial')::numeric) then return false; end if;
  if c ? 'monthly' and jsonb_typeof(c -> 'monthly') <> 'null' and not (
    jsonb_typeof(c -> 'monthly') = 'number' and (c ->> 'monthly')::numeric between 100 and 100000000 and (c ->> 'monthly')::numeric = trunc((c ->> 'monthly')::numeric)
  ) then return false; end if;
  if c ? 'plans' then
    if jsonb_typeof(c -> 'plans') <> 'object' or (select count(*) from jsonb_object_keys(c -> 'plans')) > 20 then return false; end if;
    for k, v in select * from jsonb_each(c -> 'plans') loop
      if k !~ '^(p([2-9]|[1-9][0-9]|100)|m([1-9]|1[0-2]))$' or jsonb_typeof(v) <> 'number'
         or (v #>> '{}')::numeric not between 100 and 100000000 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then return false; end if;
    end loop;
  end if;
  if c ? 'fields' and (jsonb_typeof(c -> 'fields') <> 'array' or jsonb_array_length(c -> 'fields') > 30) then return false; end if;
  return public.price_proof_ok(p_owner, c);
end $$;
