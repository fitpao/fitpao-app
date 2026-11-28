-- =====================================================================
-- Sign-up shows every document for the role (lib/legal.ts signupDocs) and records each one ticked:
--   client: terms, privacy, health disclaimer, refund policy (+ health consent when ticked, it is optional there)
--   trainer: terms, privacy, trainer agreement
-- legal_accepted still holds only what gates the app (terms + privacy [+ trainer]), so withdrawing the
-- health consent never locks anyone out
-- รันต่อจาก 20261112000000_launch_pdpa.sql
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role    public.user_role;
  v_code    text;
  v_trainer uuid;
  v_legal   text;
begin
  -- sign-up can only create trainers or clients; anything else (including 'admin') becomes a client
  v_role := case when new.raw_user_meta_data ->> 'role' = 'trainer'
                 then 'trainer'::public.user_role else 'client'::public.user_role end;
  select string_agg(x.kind || '@' || x.version, ',' order by x.ord) into v_legal
  from (
    select distinct on (kind) ord, kind, version from public.consent_items(new.raw_user_meta_data ->> 'legal')
    where kind in ('terms', 'privacy', 'trainer') order by kind, ord
  ) x;

  insert into public.profiles (id, role, full_name, invite_code, approved_at, legal_accepted)
  values (
    new.id,
    v_role,
    left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80),
    case when v_role = 'trainer' then public.generate_invite_code() end,
    case when v_role = 'trainer' then null else now() end,
    left(v_legal, 200)
  );

  -- every document ticked on the form, once each
  insert into public.consents (user_id, kind, version, source, user_agent)
  select new.id, c.kind, c.version, 'signup', left(new.raw_user_meta_data ->> 'ua', 300)
  from (
    select distinct on (kind) ord, kind, version from public.consent_items(new.raw_user_meta_data ->> 'legal') order by kind, ord
  ) c
  order by c.ord;

  if v_role = 'client' then
    v_code := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
    if v_code <> '' then
      select id into v_trainer from public.profiles
      where invite_code = v_code and role = 'trainer' and suspended_at is null and approved_at is not null;
      if v_trainer is not null then
        insert into public.coaching_relationships (trainer_id, client_id)
        values (v_trainer, new.id)
        on conflict do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;
