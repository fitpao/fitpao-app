-- =====================================================================
-- A trainer asks for a higher session price (เทรนที่ยิม / นอกสถานที่), with why and the proof; the admin approves
--   * coach_profile_requests gets kind 'price': changes = {rate, trial, reason, link?, files: [{name, path}]} (satang;
--     files in the trainer's own kyc-docs folder, up to 5, pictures or PDF).
--   * Never below the standard price of the trainer's rank (ราคากลาง) nor above the admin's cap: the server checks
--     when it is sent and again when the admin approves (the rank and the standard price live in the app's pricing).
--   * Approved, it becomes the trainer's special price (onsite_profiles.admin_rate / admin_trial) for new sales;
--     packs already bought keep their price. Written by the server only, like every request.
-- Run after 20261130000000_paid_first.sql. Safe to run twice.
-- =====================================================================

alter table public.coach_profile_requests drop constraint if exists coach_profile_requests_kind_check;
alter table public.coach_profile_requests add constraint coach_profile_requests_kind_check check (kind in ('profile', 'bank', 'price'));

-- the shape of a price request (the floor and the cap are checked by the server)
create or replace function public.price_ask_ok(p_owner uuid, c jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(c -> 'rate') <> 'number' or jsonb_typeof(c -> 'trial') <> 'number' then return false; end if;
  if (c ->> 'rate')::numeric not between 100 and 10000000 or (c ->> 'trial')::numeric < 100 or (c ->> 'trial')::numeric > (c ->> 'rate')::numeric then return false; end if;
  if (c ->> 'rate')::numeric <> trunc((c ->> 'rate')::numeric) or (c ->> 'trial')::numeric <> trunc((c ->> 'trial')::numeric) then return false; end if;
  if length(trim(coalesce(c ->> 'reason', ''))) not between 10 and 500 then return false; end if;
  if c ? 'link' and jsonb_typeof(c -> 'link') <> 'null' and not ((c ->> 'link') ~* '^https?://\S+$' and length(c ->> 'link') <= 300) then return false; end if;
  if c ? 'files' and not (jsonb_typeof(c -> 'files') = 'array' and jsonb_array_length(c -> 'files') <= 5 and public.cert_files_ok(p_owner, c -> 'files')) then return false; end if;
  -- proof: at least one file or a link
  if coalesce(jsonb_array_length(case when jsonb_typeof(c -> 'files') = 'array' then c -> 'files' end), 0) = 0
     and coalesce(c ->> 'link', '') = '' then return false; end if;
  return true;
end $$;

alter table public.coach_profile_requests drop constraint if exists coach_profile_requests_price_ok;
alter table public.coach_profile_requests add constraint coach_profile_requests_price_ok check (kind <> 'price' or public.price_ask_ok(trainer_id, changes));
