# FitPao 6.62 — UX/UI Redesign "Premium Sport Minimal"

ฐาน: `fitpao-release-2026-11-28-6.61.zip` (SHA256 `cfefa06848e8ef979ffbdd43315957239fe7a65ea1b5987eb5ff777785cf7844` ตรงกับ `04-audit/baseline.txt`)
อ้างอิงดีไซน์: FitPao Developer Handoff 6.61 (`tokens.json`, `theme-proposal.css`, `IMPLEMENTATION-SPEC.md`, ภาพ approved)
ขอบเขต: เปลี่ยนเฉพาะหน้าตา ไม่ได้เพิ่ม ลบ หรือย้าย route, เมนู, server action, API, ฐานข้อมูล, migration, auth, RLS, สิทธิ์, สวิตช์ฟีเจอร์, การคำนวณเงิน, การชำระเงิน, booking/check-in หรือ PDPA
**ยังไม่ได้ deploy** ต้องอนุมัติก่อน

---

## 1. สิ่งที่เปลี่ยน แยกตามส่วน

### 1.1 Foundation (มีผลกับทุกหน้า ทั้ง 130 หน้า)
| ไฟล์ | เปลี่ยนอะไร | เหตุผล |
| --- | --- | --- |
| `src/app/globals.css` | ตัวแปรสีใหม่ทั้งชุดตาม tokens.json (Purple `#7047EB`, Deep Purple `#321574`, Lime `#C7F36B`, Midnight `#17172B`, Lavender) · มุมโค้ง md/lg/xl/2xl = 10/14/18/22 px · `.btn-3d` ม่วง · ใหม่ `.btn-key` ไลม์ · `.icon-tile` / `.fp-3d` สำหรับไอคอน Soft 3D · `.hero` / `.page-band` / `.hero-athletes` เป็น gradient ม่วง + แสงไลม์ · `.auth-canvas` · `@font-face` Barlow + Kanit | ระบบสีและฟอนต์ใหม่จากจุดเดียว สีสถานะ (เขียว/เหลือง/แดง) ไม่เปลี่ยน |
| `src/app/layout.tsx` | เลิกเรียก Google Fonts (Prompt, IBM Plex) โหลด Barlow/Kanit จาก `public/fonts` + preload · theme-color ขาว | ฟอนต์ตาม CI, ไม่พึ่งเน็ตตอน build, ไม่ส่งข้อมูลผู้ใช้ไปบุคคลที่สาม, CSP ไม่ต้องแก้ |
| `public/fonts/barlow/*` | Barlow 400/500/600/700 (latin) + `OFL.txt` | จาก `@fontsource/barlow` 5.3.0 (SIL OFL 1.1) · Kanit เดิมใน `public/fonts/kanit` (OFL) |
| `src/components/brand.tsx`, `src/lib/brand-assets.ts` | `Wordmark` / `Logo` / `BrandLockup` / `Mark` ใช้ภาพโลโก้ที่อนุมัติ, `Icon3D` ใส่มุมโค้งและเงาเบา · export และ props เดิมใช้ได้ทั้งหมด · `BRAND.th` ไม่เปลี่ยน | โลโก้ FitPao ใหม่ทุกจุดที่ใช้ component เดิม (แถบข้าง, แถบบนมือถือ, หน้าเข้าสู่ระบบ, ใบเสร็จ, ใบแจ้งหนี้ Wellness, หน้า pending/suspended ฯลฯ) |
| `src/components/ui/button.tsx` | variant ใหม่ `key` (ไลม์) · ความสูง sm/md/lg = 36/44/52 px | ปุ่มสำคัญหน้าละปุ่ม, touch target 44 px |
| `src/components/ui/field.tsx` | ช่องกรอกสูง 44 px มุม 14 px focus ring ม่วง | tokens: input radius 14, touch 44 |
| `src/components/ui/misc.tsx` | `Panel` การ์ดขาวมุม 18 + เงาเบา · `Badge` แคปซูล · `PageHeader` เรียบบนพื้นหลัง (tile ไอคอน 3D + ชื่อ + คำอธิบาย) ไม่ใช่แถบ gradient แล้ว · `EmptyState`, `TargetBar` | spec: header เรียบ, gradient เฉพาะ hero/การ์ดบริการ |
| `src/components/ui/band-art.tsx` | ไอคอนหมวดเป็น tile ข้างชื่อหน้า (เลือกจาก path เหมือนเดิม) | |
| `src/components/shell/app-shell.tsx`, `nav.tsx`, `phone-top-bar.tsx` | แถบข้างเดสก์ท็อป Deep Purple + โลโก้ขาว + ช่องที่อยู่ม่วงมีขีดไลม์ · แถบบนมือถือขาวมีโลโก้ · แถบล่าง: ไอคอนเส้นเดิม ช่องที่อยู่เป็นแคปซูลลาเวนเดอร์ | ลำดับเมนู, การกรอง mobile/desktop, 5 ช่องแรก, badge และ active route ไม่เปลี่ยน |
| ทุกหน้า (`src/app/**`, `src/components/**`) | class มุมโค้ง `rounded-[10px]`→16, `rounded-[12px]`→14, การ์ด `border-line bg-surface` เพิ่มเงาเบา | เปลี่ยนเฉพาะ class หน้าตา (codemod) |

### 1.2 แบรนด์ ไอคอน และไฟล์ระบบ
| ไฟล์ | เปลี่ยนอะไร |
| --- | --- |
| `public/brand/fitpao-wordmark.webp`, `fitpao-wordmark-white.webp`, `fitpao-lockup.webp`, `fitpao-mark.webp`, `fitpao-mark-white.webp` (ใหม่) | จาก `02-assets/logo` ย่อขนาดสำหรับเว็บ · รุ่นขาวทำจากภาพ master เดียวกัน (ตัวอักษร+วงแหวนขาว, ไลม์และแกนม่วงคงเดิม) |
| `public/brand/icons/*.webp` (28 ไฟล์ ชื่อเดิม key เดิม) | Premium Soft 3D tile 256×256 — ดูข้อ 3.3 |
| `src/app/icon.png` (แทน `icon.svg`), `favicon.ico`, `apple-icon.png`, `public/brand/icon-192/512.png`, `icon-maskable-192/512.png` | ตัดจาก `app-icon-concept-1024.png` ไม่มีขอบดำ · maskable: วงแหวนอยู่ใน safe zone 80% |
| `src/app/opengraph-image.png` | lockup ใหม่บนพื้นลาเวนเดอร์ 1200×630 |
| `public/brand/logo-email.png`, `lockup-stacked.png` | โลโก้ใหม่ ขนาดไฟล์เดิม |
| `src/app/manifest.ts` | สีพื้น `#F8F7FC` theme ขาว (ไอคอน path เดิม) |
| `public/sw.js` | `VERSION` v3 → v4 เท่านั้น เพื่อให้มือถือทิ้งโลโก้/ไอคอนเก่าที่แคชไว้ (path `/brand/` เดิม) |
| `public/offline.html` | สีใหม่ + ใช้ `/brand/icon-192.png` (แคชไว้ตอนติดตั้งอยู่แล้ว) แทน SVG สัญลักษณ์เก่า |
| `src/app/global-error.tsx`, `src/app/not-found.tsx` | สีใหม่ / โลโก้ |
| `src/lib/emails/billing.ts`, `trainer-approved.ts`, `src/lib/notify-onsite.ts` | สีใน HTML อีเมล (ข้อความไม่เปลี่ยน) |
| `src/lib/ai-images.ts` | คำบรรยายสีแบรนด์ใน preset ภาพ AI เป็นม่วง/ไลม์ (ขึ้นต้นด้วยข้อความเดิมตาม unit test) |

### 1.3 Auth
- `src/app/(auth)/layout.tsx`: พื้นลาเวนเดอร์ + แสงม่วง/ไลม์ที่มุม, lockup ใหญ่ขึ้น, ลิงก์เอกสารกฎหมายครบเหมือนเดิม, ช่องภาพ AI `auth.hero` เดิม
- `login-form.tsx`: ไอคอนในช่อง, ปุ่มแสดง/ซ่อนรหัสผ่าน (ฝั่งเบราว์เซอร์อย่างเดียว), ปุ่มไลม์ "เข้าสู่ระบบ / Log In →" · ฟิลด์ `email` `password` `next`, captcha, error, ลืมรหัสผ่าน และ server action `signIn` เหมือนเดิม
- สมัคร / ลืมรหัส / ตั้งรหัสใหม่: ปุ่มหลักไลม์, หัวข้อกลางหน้า
- **ไม่ได้เพิ่ม** ปุ่ม Apple/Google/Facebook (ยังไม่มี provider) และหน้า Welcome (ไม่มี route เดิม)

### 1.4 แต่ละบทบาท (หน้าตาอย่างเดียว ข้อมูลและเงื่อนไขเดิม)
- **Client** `src/app/client/page.tsx`: hero นักกีฬาบนม่วง, การ์ดบริการกรอบกลมไอคอน 3D, การ์ดวันนี้ gradient ม่วง ปุ่มเช็คอิน/เริ่มฝึกไลม์ · เมนู AllServices / แยกหมวด (`home_groups`), การปัดซ้ายขวา, badge/dot, ช่องภาพ AI ไม่เปลี่ยน
- **Trainer**: ใช้ foundation (งานวันนี้, ดูแลลูกค้า 6 เครื่องมือ, กระเป๋ารายได้, ปรับราคา, monitoring, rank ลำดับเดิม) · นามบัตร: ฟอนต์ Barlow/Kanit, ชื่อแบรนด์ "FitPao" จุดไลม์
- **Gym** `src/app/gym/page.tsx`: ScanBox อยู่ในการ์ดม่วงขอบสแกนไลม์ (component และ action เดิม), KPI 2 ตัวเดิมมี tile ไอคอน · ปุ่มเช็คอินไลม์
- **Admin**: ใช้ foundation (เมนู 22 รายการ, KPI, กิจกรรมเดือน, รายรับ 6 เดือน, ถอนเงิน, สมัครล่าสุด) กราฟเป็นม่วง
- **Wellness Provider**: ใช้ foundation (นัดวันนี้ / ประวัติ / กลับหน้าหลัก)

### 1.5 สีที่เขียนตรงในหน้า (เปลี่ยนจากกรมท่า/ส้มเป็น CI ใหม่)
`onsite/next-up.tsx`, `client/wallet-pass.tsx` (บัตรสมาชิก/เทรนเนอร์; บัตรรายวันยังส้ม, PT ยังเขียว), `client/onsite/session/[id]` (สรุปหลังเทรน), `promo/cards.tsx`, `promo/home-deals.tsx`, `tools/paper.tsx` (แบบฟอร์มพิมพ์), `guide-spotlight.tsx` (สีพลุ), `chat-window.tsx`, `push-toggle.tsx`, `date-strip.tsx` / `meal-plan-builder.tsx` / `client/wellness` (ตัวที่เลือก: ดำ → ม่วง), `buy-first.tsx`, `admin/ai-images`, ข้อความสีพีชบนแถบม่วงในหน้าบัญชี → ไลม์

---

## 2. ผลการทดสอบ (รันจริงในเครื่องทดสอบ 28 พ.ย. 2026, Node 22.23.5, `npm ci` จาก lockfile เดิม)
| คำสั่ง | baseline 6.61 | 6.62 |
| --- | --- | --- |
| `npm run typecheck` | ผ่าน | ผ่าน |
| `npm run test:logic` | 235/235 ผ่าน | 235/235 ผ่าน |
| `npm run test:db` (Postgres จริงผ่าน embedded-postgres) | 1,072 PASS, 0 FAIL | 1,072 PASS, 0 FAIL |
| `npm run test:security` | 13 PASS, 0 FAIL | 13 PASS, 0 FAIL |
| `npm run build` (production) | — | ผ่าน 150 รายการ · รายชื่อ route เท่ากับ 6.61 ทุกตัว ต่างเพียง `/icon.svg` → `/icon.png` |

**ตรวจหน้าจอทั้ง 130 page.tsx** (`04-audit/route-inventory.csv`) × มือถือ 390 px และเดสก์ท็อป 1366 px = 260 ภาพ ทั้งก่อนและหลัง ใน sandbox ที่แทน Supabase ด้วยข้อมูลจำลอง (ไม่อยู่ใน source ที่ส่ง):
- สถานะ HTTP, ปลายทาง redirect และหัวข้อ H1 ของทั้ง 260 คู่ **ตรงกันทุกรายการ** ก่อน/หลัง (194 หน้าแสดงผล, 56 หน้า 404 เพราะ id จำลองไม่มีข้อมูล, 10 หน้า error เพราะข้อมูลจำลองไม่ครบ — เกิดเหมือนกันใน 6.61)
- ไม่มี JavaScript error ในเบราว์เซอร์
- หน้าที่ error ใน sandbox (ข้อมูลจำลองไม่พอ ไม่ใช่โค้ด): `/gym/info`, `/gym/quests`, `/gym/quests/screen`, `/trainer/gyms`, `/trainer/clients/[clientId]/report`

**ยังไม่ได้ทดสอบ** (ต้องใช้ Supabase/บริการจริง): login จริง, captcha (Turnstile), redirect `next`, ลืม/ตั้งรหัสผ่านผ่านอีเมล, RLS ขณะใช้งานจริง, การชำระเงิน/webhook, แจ้งเตือน push, ติดตั้ง PWA และแคชบนมือถือจริง, คีย์บอร์ดมือถือ, screen reader

---

## 3. ยังรออนุมัติ / งานค้าง
1. **โลโก้**: ใช้ไฟล์ raster จาก handoff (candidate) ยังไม่มี vector master ที่รับรอง — ต้องเก็บขอบและทำ vector ก่อนใช้งานจริง และตรวจเครื่องหมายการค้า (trademark clearance) ชื่อ/โลโก้ FitPao
2. **App icon / PWA / store**: ตัดจาก app-icon concept (มีแสง glossy จากภาพ concept) ต้องมีไฟล์ master สำหรับ App Store / Play Store
3. **ไอคอน 13 ตัวที่ handoff ไม่มีแบบใหม่** (bell, find, gift, gym, idcard, price, profile, promo, qr, quest, tag, users, wallet): ใช้ไอคอนเดิมปรับโทนกรมท่า→ม่วง และส้ม→ไลม์ (ยกเว้น promo, price, tag ที่ส้มสื่อโปรโมชัน) วางบน tile เดียวกับชุดใหม่ — เป็นของชั่วคราว รอทีมออกแบบ
4. **Wellness** ใช้ไอคอนหัวใจ (health tile) แทนดอกบัวตาม spec — tile ชั่วคราวจนกว่าจะมีไอคอน movement ที่อนุมัติ
5. **ตัวเลือกสีที่ผู้ใช้เลือกได้**: นามบัตรเทรนเนอร์ตัวเลือก key `navy` (ค่าเริ่มต้น) เปลี่ยนเป็นม่วง FitPao ป้าย "ม่วง FitPao" และสีโฆษณา key `navy` เป็นม่วงป้าย "ม่วง" — key ที่บันทึกในฐานข้อมูลไม่เปลี่ยน ของเก่ายังเปิดได้ แต่หน้าตาเปลี่ยน ขออนุมัติ
6. ค่าสีสำรองใน server action `src/actions/admin-promo.ts` (`#14345c`) **ไม่ได้แก้** ตาม guardrail (หน้า admin ตั้งค่าเริ่มต้นใหม่เป็น `#321574` แล้ว)
7. ไฟล์ SVG เก่าที่ไม่มีโค้ดเรียกใช้ใน `public/brand/` (`logo.svg`, `logo-white.svg`, `mark.svg`, `mark-flat.svg`) ยังคงไว้ (URL อาจถูกลิงก์จากภายนอก) ลบได้เมื่อมี vector ใหม่
8. ปุ่มขนาด `sm` สูง 36 px (ใช้ในตาราง/แถวแน่น) ต่ำกว่า 44 px — ขยายทั้งหมดจะทำให้ตารางหลังบ้านยาวขึ้นมาก รอตัดสินใจ
9. Barlow: ฟอนต์ OFL จาก `@fontsource/barlow` 5.3.0 เฉพาะ subset latin — ตรวจ license แล้วแนบไฟล์ OFL ไว้ · Kanit ในโปรเจกต์มีอยู่แล้ว (OFL)
10. ไม่ได้ deploy ต้องทดสอบบน staging กับ Supabase จริงตามรายการในข้อ 2 ก่อน
