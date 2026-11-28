-- =====================================================================
-- Feature switches the admin turns on and off at หลังบ้าน → สวิตช์ฟีเจอร์ (/admin/settings)
--   feature_switches     one row per switch. Everyone may read it (pages need it to decide what to show);
--                        nobody writes from a browser: the server writes with the secret key after
--                        requireAdmin() (role = 'admin' in profiles) and records it in admin_audit
--   athlete              หมวดนักกีฬา (replaces the NEXT_PUBLIC_FEATURE_ATHLETE env var: no redeploy needed)
--   feature_on(key)      true while a switch is on (a missing row counts as off)
--   my_athlete_access()  now also needs the athlete switch, so new labs / BP / meds are refused while it is off
-- Run after 20261113000000_signup_consents.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.feature_switches (
  key         text primary key check (key in ('athlete')),
  enabled     boolean not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null
);
-- starts the way the app has run so far: athlete section on
insert into public.feature_switches (key, enabled) values ('athlete', true) on conflict (key) do nothing;

alter table public.feature_switches enable row level security;
drop policy if exists "switches: everyone reads" on public.feature_switches;
create policy "switches: everyone reads" on public.feature_switches
  for select to anon, authenticated using (true);
-- read only for browsers; changes go through the server (secret key) after the admin check
revoke all on public.feature_switches from anon, authenticated;
grant select on public.feature_switches to anon, authenticated;

create or replace function public.feature_on(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select fs.enabled from public.feature_switches fs where fs.key = p_key), false);
$$;
revoke all on function public.feature_on(text) from public;
grant execute on function public.feature_on(text) to anon, authenticated, service_role;

-- the athlete tables' "adds" policies call this: switched off = no new labs, BP readings or medicines
create or replace function public.my_athlete_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('athlete') and exists (
    select 1 from public.subscriptions s join public.packages p on p.id = s.package_id
    where s.client_id = auth.uid() and s.status = 'active' and p.tier = 'athlete'
      and s.current_period_start <= now() and s.current_period_end > now()
  );
$$;
