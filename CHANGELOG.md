# CHANGELOG — ฟิตเป้า / FitPao

## 6.62 — 2026-11-28 · UX/UI ใหม่ทั้งระบบตาม Brand Identity FitPao (Premium Sport Minimal)

ฐาน: `fitpao-release-2026-11-28-6.61.zip` (SHA256 `cfefa068…c7844` ตรงกับ `04-audit/baseline.txt`) · อ้างอิง: `FitPao-Dev-Handoff-6.61`
ขอบเขต: **หน้าตาอย่างเดียว** — ไม่แก้ route (ยังเป็น 130 `page.tsx`), server actions, API, migration/ฐานข้อมูล, auth, RLS, สิทธิ์,
การคำนวณเงิน, สวิตช์ฟีเจอร์, payment/webhook, booking/check-in, PDPA · ไม่เพิ่มฟีเจอร์จากภาพ concept (ไม่มี social login, ไม่มีหน้า Welcome ใหม่, ไม่มี KPI สมมติ)

### Foundation
- `src/app/globals.css`: tokens ใหม่ (Electric Purple `#7047EB`, Deep Purple `#321574`, Energy Lime `#C7F36B`, Midnight `#17172B`, Lavender, gold/water/sky/energy) โดยคงชื่อตัวแปรเดิมทั้งหมด (ไม่ใช้ global replace — สีสถานะเขียว/เหลือง/แดงคงเดิม), radius md/lg/xl/2xl นุ่มขึ้น, `.btn-3d` ม่วง, `.btn-key` ไลม์ (ตัวหนังสือ Midnight), `.hero`/`.page-band` ม่วง, `.icon-tile` + `img.fp-icon`, `.fp-bar`, `.page-head`, เงาการ์ดกลาง, @font-face Barlow + Kanit
- ฟอนต์: Barlow (`public/fonts/barlow`, @fontsource/barlow 5.3.0, SIL OFL — แนบ `OFL.txt`) + Kanit (มีอยู่แล้ว) เสิร์ฟจากเว็บเอง เลิกเรียก Google Fonts (`src/app/layout.tsx` preload 2 ไฟล์)
- โลโก้: `src/components/brand.tsx`, `src/lib/brand-assets.ts` ใช้ไฟล์ raster จากภาพ approved (`public/brand/fitpao-wordmark*.webp`, `fitpao-lockup*.webp`) — ลบเฉพาะขอบสีจากการตัดพื้น ไม่วาดใหม่; สัญลักษณ์เดิม (วงแหวนกรมท่า + ลูกศร) เลิกใช้; `Mark` = ไอคอนแอปใหม่
- ไอคอนแอป/PWA: `public/brand/icon-192/512.png`, `icon-maskable-192/512.png` (safe zone ตรวจแล้ว: สัญลักษณ์รัศมี 34% ≤ 40%), `src/app/apple-icon.png`, `src/app/icon.png` (แทน `icon.svg` ที่ลบ), `favicon.ico`, `opengraph-image.png`, `manifest.ts` (theme/background), `public/offline.html`, `public/sw.js` → `fitpao-v4` (ล้างแคช `/brand/*` เก่า)
- ไอคอน 3D 28 คีย์ (ชื่อไฟล์/คีย์เดิม): 15 จาก soft3d-tiles, 7 จาก legacy (เปลี่ยนสีส้ม/กรมท่าเป็นไลม์/ม่วง; promo คงส้ม), 6 จาก source เดิมที่เปลี่ยนสี; Wellness = หัวใจ (ไม่ใช้ดอกบัว)
- ภาพ `public/brand/v5/hero-athletes.webp`, `sponsor-bottle.webp`: เปลี่ยนโทนพื้น/ขอบเป็นม่วง-ไลม์ (ไม่แตะผิว/ใบหน้า)
- อีเมล (`src/lib/emails/*`, `src/lib/notify-onsite.ts`): สีใหม่, `logo-email.png` ใหม่ (ขนาดแสดง 180×46)

### Shell และส่วนประกอบกลาง
- `shell/app-shell.tsx`, `shell/nav.tsx`, `shell/phone-top-bar.tsx`: sidebar ม่วงเข้ม + โลโก้ขาว + แถบไลม์ที่รายการที่เลือก; แถบบนมือถือขาว + โลโก้สี; แถบล่างขาวโปร่ง active เป็นแคปซูล (กติกา 5 ช่องแรก/`mobile`/`desktop`/badge เดิม); เพิ่ม `NavIcon`
- `ui/button.tsx` (variant `key`, สูง 44/36 px + พื้นที่แตะ 44 px), `ui/field.tsx` (44 px, มุม 14, ตัวอักษร 16 px, focus ring, `aria-invalid`), `ui/misc.tsx` (Panel 18 px + เงา, PageHeader แบบเรียบ + tile 3D, Badge แคปซูล, EmptyState), `ui/band-art.tsx`
- `chat/chat-screen.tsx` แถบหัวขาว, `onsite/tabs.tsx` segmented ม่วง, `admin/admin-menu.tsx` เมนู 22 รายการแบบ tile (มือถือ)

### หน้า
- Auth: `(auth)/layout.tsx`, `auth/login-form.tsx` (ไอคอนในช่อง, ปุ่มแสดง/ซ่อนรหัสผ่านฝั่งเบราว์เซอร์, ปุ่มไลม์), หัวข้อ login/register/forgot/reset; `signIn`, `next`, captcha, error, ลิงก์ลืมรหัส/สมัคร/เอกสารกฎหมาย เหมือนเดิม
- `/` landing: แถบม่วง + นักกีฬา + ปุ่มไลม์ (เนื้อหาเดิม)
- Client home: การ์ดบริการ tile 3D, เมนู (เดิม: 10 ช่อง/หน้า, `home_groups`), การ์ดวันนี้ (เช็คอิน = ปุ่มไลม์)
- Trainer home: หัวข้อ section, กระเป๋ารายได้เด่นขึ้น (ลำดับ workflow เดิม)
- Gym `/gym`: การ์ดสแกนม่วง (ScanBox เดิม, ปุ่มไลม์), KPI 2 ตัวเดิมพร้อมไอคอน (จอ < 480px ไอคอนอยู่บน ไม่ให้คำว่า "ขายในแอปวันนี้" ขาดกลางคำ)
- Admin `/admin`: KPI มีไอคอน (ค่าเดิมทั้งหมด)
- สีที่ hard-code: wallet pass, guide confetti, global-error, home-deals, session summary, next-up, prep-list, buy-first, chat, ai-images preview, promo chips/AD_TONES label, push toggle, promo form defaults, account pages, trainer earnings/report header, เครื่องมือพิมพ์บัตร/โปรไฟล์ (canvas ใช้โลโก้ใหม่) และฟอร์มพิมพ์
- `src/lib/ai-images.ts`: preset style ของ AI ใช้ palette ใหม่

### ทดสอบ
ดู `docs/QA-6.62.md` (typecheck, test:logic, test:db, test:security, build, กวาดหน้าจอ 130 หน้า ก่อน/หลัง)

### หมายเหตุ
- ไม่แก้ค่าสีสำรอง `#14345c` ใน `src/actions/admin-promo.ts` (เป็น server action ใช้เมื่อสีที่ส่งมาไม่ถูกรูปแบบ) — ฟอร์มส่งค่าสีใหม่อยู่แล้ว เปลี่ยนได้เมื่ออนุมัติ
- ไฟล์โลโก้เก่า `public/brand/logo.svg`, `logo-white.svg`, `mark.svg`, `mark-flat.svg`, `lockup-stacked.png` ไม่มีโค้ดอ้างถึงแล้ว เก็บไว้เผื่อลิงก์ในอีเมลที่ส่งไปก่อนหน้า ลบได้เมื่ออนุมัติ
