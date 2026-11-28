-- =====================================================================
-- Security hardening (review of 2026-11-14). Nothing a signed-in user can do changes.
--  1. Signed-out visitors (anon) keep only what the public pages read: active packages and feature switches.
--     The first migration left Supabase's default grants on its tables; row level security already returned
--     no rows to them, now the grants are gone too (a second wall if a policy is ever written too loosely).
--  2. Nobody signed in or out holds TRUNCATE / REFERENCES / TRIGGER on app tables (TRUNCATE skips row level
--     security; the API doesn't offer it, but the grant shouldn't exist either).
--  3. SECURITY DEFINER functions: signed-out visitors can call none of them except feature_on(); signed-in users
--     keep exactly the ones they had; the server key keeps all of them. Trigger functions are left alone.
-- supabase/tests/security-audit.mjs (npm run test:security) checks these stay true as migrations are added.
-- Run after 20261122000000_cases.sql. Safe to run twice.
-- =====================================================================

do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
  loop
    execute format('revoke all on public.%I from anon', r.relname);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', r.relname);
  end loop;
end $$;

-- what the signed-out pricing page and switches read (row level security still limits packages to active ones)
grant select on public.packages, public.feature_switches to anon;

do $$
declare r record;
begin
  for r in
    select format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as sig,
           has_function_privilege('authenticated', p.oid, 'execute') as signed_in
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and p.proname <> 'feature_on'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
    if r.signed_in then execute format('grant execute on function %s to authenticated', r.sig); end if;
  end loop;
end $$;
