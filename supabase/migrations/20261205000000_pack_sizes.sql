-- =====================================================================
-- แพ็กเป็นครั้งตามที่แอดมินตั้ง (README 6.36): ไม่ใช่แค่ 1 / 10 / 20 อีกต่อไป แอดมินเพิ่ม แก้ ลบแพ็กได้ที่ /admin/pricing
-- (เริ่มต้น 1 · 10 · 20 · 30 · 40 · 50 ครั้ง) ขนาดใดก็ได้ 1–100 ครั้ง ทดลองเป็น 1 ครั้งเสมอ
-- The sizes on sale, their % off and how long each lasts are the admin's (app setting); the database only keeps the
-- shape sane. Run after 20261204000000_pack_requests.sql. Safe to run twice.
-- =====================================================================
alter table public.session_packs drop constraint if exists session_packs_plan_check;
alter table public.session_packs add constraint session_packs_plan_check check (
  (kind = 'trial' and sessions = 1)
  or (kind = 'pack' and sessions between 1 and 100)
  or (kind = 'monthly' and sessions between 1 and 12 and mode = 'gym' and travel_fee_satang = 0)
);

alter table public.session_offers drop constraint if exists session_offers_plan_check;
alter table public.session_offers add constraint session_offers_plan_check check (
  (kind = 'pack' and sessions between 1 and 100)
  or (kind = 'monthly' and sessions between 1 and 12 and mode = 'gym')
);
