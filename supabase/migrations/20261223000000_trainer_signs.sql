-- ============================================================================================================
-- 20261223000000_trainer_signs.sql (README 6.72): the trainer signs where the paper has a trainer's line.
--   1. signatures.subject 'form_trainer': the trainer's own signature on a form they send (consent, agreement…),
--      drawn on the trainer's page before sending. The client's stays subject 'form'.
--   2. trainer_tax_profiles.sign_strokes: the trainer's saved "ผู้รับเงิน" signature, reused on receipts.
--      trainer_receipts.seller_sign: the signature printed on that receipt (a copy, so changing the saved one later
--      doesn't change receipts already issued).
-- Same drawing format as signatures.strokes. Additive only; safe to run twice. Run after 20261222000000.
-- ============================================================================================================

do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.signatures'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%subject%' and pg_get_constraintdef(oid) like '%session%'
  loop
    execute format('alter table public.signatures drop constraint %I', c);
  end loop;
end $$;
alter table public.signatures add constraint signatures_subject_check check (subject in ('session', 'form', 'form_trainer'));

alter table public.trainer_tax_profiles add column if not exists sign_strokes text
  check (sign_strokes is null or (length(sign_strokes) between 20 and 40000 and sign_strokes ~ '^([ML][0-9]{1,3} [0-9]{1,3})+$'));
alter table public.trainer_receipts add column if not exists seller_sign text
  check (seller_sign is null or (length(seller_sign) between 20 and 40000 and seller_sign ~ '^([ML][0-9]{1,3} [0-9]{1,3})+$'));
