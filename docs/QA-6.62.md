# FitPao 6.62 — Test Report (UX/UI redesign จาก 6.61)

วันที่: 28 พ.ย. 2026 · Node 22.23.5 · npm 10.9.9 · ติดตั้งด้วย `npm ci` จาก `package-lock.json` เดิม (ไม่เพิ่ม/ลบ dependency)
Baseline: `fitpao-release-2026-11-28-6.61.zip` SHA256 `cfefa06848e8ef979ffbdd43315957239fe7a65ea1b5987eb5ff777785cf7844` (ตรงกับ `04-audit/baseline.txt`) สำรองไว้แยก ไม่ได้แก้ไฟล์ต้นฉบับ

## 1. คำสั่งตาม README (รันจริงบนโค้ด 6.62 ฉบับส่งมอบ)
| คำสั่ง | ผล |
|---|---|
| `npm run typecheck` | ผ่าน (exit 0) |
| `npm run test:logic` | ผ่าน 235/235 |
| `npm run build` (production) | ผ่าน — Compiled successfully, route list เท่าเดิม |
| `npm run test:db` (Postgres จริงผ่าน embedded-postgres, schema + RLS) | ALL PASSED (1,072 บรรทัด PASS, 0 FAIL) |
| `npm run test:security` | ALL PASSED |

ไม่มีการแก้ migration, server action, API route, RLS, auth, การคำนวณเงิน, สวิตช์ฟีเจอร์, payment/webhook, booking/check-in หรือ PDPA — ไฟล์ `src/actions/*`, `src/app/api/*`, `supabase/*`, `src/proxy.ts` ไม่ถูกแก้เลย (ตรวจด้วย diff กับ baseline)

## 2. กวาดหน้าจอครบ 130 `page.tsx` (ก่อน/หลัง)
วิธี: รัน production build ของ 6.61 และ 6.62 เทียบกัน ต่อกับ mock Supabase สำหรับ QA (ข้อมูล seed สมมติเท่านั้น ไม่มีข้อมูลลูกค้าจริง) ล็อกอินตามบทบาท client / trainer / gym / admin / provider เปิดทุก route ที่ขนาดมือถือ 390px
ผล: **130/130 หน้า สถานะ HTTP และปลายทาง redirect ตรงกับ 6.61 ทุกหน้า** · console error ใหม่ 0
- 200 = 102 หน้า · 404 = 23 หน้า (route ที่ต้องมี id จริงในฐานข้อมูล) · 500 = 5 หน้า (ตารางที่ mock ไม่ได้จำลอง) — **ตัวเลขเท่ากันทั้งก่อนและหลัง** จึงไม่ใช่ regression แต่หน้ากลุ่มนี้ต้องตรวจด้วยตาอีกครั้งบน Supabase ทดสอบจริง

| ระบบ | Route | HTTP | หมายเหตุ | เทียบ 6.61 |
|---|---|---|---|---|
| Auth/Shared | `/forgot-password` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/login` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/register` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/reset-password` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/ai-images/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Admin | `/admin/ai-images` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/audit` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/cases/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Admin | `/admin/cases` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/data` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/exercises` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/gyms/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Admin | `/admin/gyms` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/onsite` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/packages` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/payments` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/payouts` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/pdpa` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/pricing` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/profile-requests` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/promo` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/quests` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/revenue` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/reviews` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/settings` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/trainers` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/users/[id]/health` | 500 | error เท่ากับ 6.61 (seed จำลองไม่ครบตาราง) | ตรงกัน |
| Admin | `/admin/users/[id]` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/users` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/wellness/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Admin | `/admin/wellness/billing/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Admin | `/admin/wellness/billing` | 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/wellness` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/account` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/account/privacy` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/athlete` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/billing` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/billing/pay/[paymentId]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client/body` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/chat/coach` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/chat/gym/[trainerId]` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/chat` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/deals` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/find/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client/find` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/form-check/[id]` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/form-check` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/gyms/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client/gyms` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/gyms/passes` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/intake` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/meals` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/notify` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/online` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/onsite` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/onsite/session/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/quests/in/[token]` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/quests` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/reports/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client/reports` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/supplements` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/wallet` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/wellness/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Client | `/client/wellness` | 200 | แสดงผล | ตรงกัน |
| Client | `/client/workouts` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/coach/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Gym | `/gym/info` | 500 | error เท่ากับ 6.61 (seed จำลองไม่ครบตาราง) | ตรงกัน |
| Gym | `/gym/money` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/promo` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/quests` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/quests/screen` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/sales` | 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/sell` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/legal/[kind]` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/legal/accept` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/legal` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/onsite/checkin/[code]` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/onsite/o/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Auth/Shared | `/` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/pay/ad/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Auth/Shared | `/pay/gym/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Auth/Shared | `/pay/pack/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Auth/Shared | `/pending` | 200 | แสดงผล | ตรงกัน |
| Provider | `/provider/history` | 200 | แสดงผล | ตรงกัน |
| Provider | `/provider/invoice/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Provider | `/provider` | 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/receipt/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Auth/Shared | `/suspended` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/account` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/account/privacy` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/chat/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/chat/gym/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/chat` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/athlete` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/intake` | 500 | error เท่ากับ 6.61 (seed จำลองไม่ครบตาราง) | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/meal-plans/new` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/programs/new` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/report` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/supplements` | 500 | error เท่ากับ 6.61 (seed จำลองไม่ครบตาราง) | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/workouts/[workoutId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/earnings` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/form-checks/[id]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/form-checks` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/gyms/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Trainer | `/trainer/gyms` | 500 | error เท่ากับ 6.61 (seed จำลองไม่ครบตาราง) | ตรงกัน |
| Trainer | `/trainer/notify` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/assess/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/checkin/[id]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Trainer | `/trainer/onsite/clients/[clientId]/meals/new` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Trainer | `/trainer/onsite/clients/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/promo` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/reviews` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/sell` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/setup` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/verify` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/pick` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Trainer | `/trainer/planner/[clientId]` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/prices` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/profile` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/rank` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/card` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/forms/[key]` | 404 | 404 (id/ข้อมูลจำลองไม่มี) | ตรงกัน |
| Trainer | `/trainer/tools` | 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/profile` | 200 | แสดงผล | ตรงกัน |

## 3. ภาพก่อน/หลังแยกบทบาท
`before-after-auth.png`, `-client.png`, `-trainer.png`, `-gym.png`, `-admin.png`, `-provider.png` (มือถือ 390px, tablet 820px, desktop 1280px; รวมทดสอบ 320px ของหน้าลูกค้า)

## 4. Accessibility / responsive
Contrast (WCAG AA 4.5:1 สำหรับตัวหนังสือ):
```
17.59:1  AA  ink #17172B on surface
16.50:1  AA  ink on canvas
 6.26:1  AA  muted on surface
 5.87:1  AA  muted on canvas
 5.54:1  AA  muted on surface-2
 8.64:1  AA  brand-ink #5030B5 on surface
 7.31:1  AA  brand-ink on brand-soft
 5.54:1  AA  brand #7047EB on surface (text/icons)
 5.54:1  AA  white on brand #7047EB (buttons)
 6.76:1  AA  white on btn-3d dark end #6038DD
14.05:1  AA  white on deep purple #321574
13.79:1  AA  midnight on lime #C7F36B (key CTA)
12.44:1  AA  nav-fg on nav
 8.62:1  AA  nav-muted on nav
 5.54:1  AA  white on nav-active #7047EB
 4.75:1  AA  lime-light #DDF8A0 on #7047EB (band link)
 5.10:1  AA  green on green-soft
 4.76:1  AA  red on red-soft
15.77:1  AA  ink on yellow-soft
 5.66:1  AA  white on red badge
 5.45:1  AA  white on day pass #B8431A
 3.38:1  AA-large  white on day pass #E8622A (light end)
```
- ปุ่ม/ช่องกรอกหลัก สูง 44px ขึ้นไป · focus ring `--brand-ink` 2px · `prefers-reduced-motion` ปิดแอนิเมชันไกด์ · safe-area แถบล่างเดิม
- ภาษาไทย: line-height หัวข้อ 1.3 / เนื้อหา 1.5 · แก้การตัดคำ "ขายในแอปวันนี้" บนการ์ด KPI ยิม (จอ < 480px ไอคอนขึ้นบน)
- ข้อจำกัด: ยังไม่ได้ทดสอบ screen reader และ keyboard navigation แบบเต็มทุกหน้า, ยังไม่ได้ทดสอบบนเครื่องจริง iOS/Android (คีย์บอร์ดมือถือ, ติดตั้ง PWA)

## 5. ที่มาของไอคอน 3D (28 คีย์เดิม ชื่อไฟล์เดิม)
```
assessment	soft3d-tiles/goal
bell	source-fallback (recoloured)
body	soft3d-tiles/body
calendar	soft3d-tiles/calendar
chart	soft3d-tiles/chart
chat	soft3d-tiles/chat
find	legacy (recoloured)
formcheck	soft3d-tiles/formcheck
gift	source-fallback (recoloured)
gym	legacy (recoloured)
idcard	legacy (recoloured)
meal	soft3d-tiles/meal
medal	soft3d-tiles/medal
package	soft3d-tiles/package
price	legacy (recoloured)
profile	source-fallback (recoloured)
promo	legacy (recoloured)
qr	source-fallback (recoloured)
quest	legacy (recoloured)
results	soft3d-tiles/results
supplement	soft3d-tiles/supplement
tag	source-fallback (recoloured)
tools	soft3d-tiles/settings
trophy	soft3d-tiles/trophy
users	source-fallback (recoloured)
wallet	legacy (recoloured)
wellness	soft3d-tiles/health
workout	soft3d-tiles/workout
```
Wellness ใช้หัวใจ/ชีพจร (ไม่ใช้ดอกบัว) · ไอคอน "recoloured" คือภาพเดิมที่เปลี่ยนสีเป็นม่วง/ไลม์ชั่วคราว ต้องให้ทีมออกแบบอนุมัติหรือทำใหม่

## 6. สิ่งที่ยังไม่ได้ทดสอบ / blockers
- Supabase จริง, Beam Checkout จริง, อีเมลจริง, push notification จริง: ไม่มี credential ใน environment นี้ (ทดสอบผ่าน test:db กับ Postgres จริงแทนในส่วนฐานข้อมูล)
- 5 หน้าที่ error ใน mock และ 23 หน้าที่ต้องมี id: ตรวจโค้ดแล้ว แต่ยังไม่เห็นภาพจริง
- Social login (Apple/Google/Facebook) และหน้า Welcome ในภาพ concept: **ไม่ได้เพิ่ม** เพราะไม่มีใน source/provider — รออนุมัติ
- ไม่ได้ deploy

## 7. รออนุมัติก่อนใช้งานจริง
1. โลโก้: ไฟล์ปัจจุบันเป็น raster จากภาพ approved (ลบขอบสีอย่างเดียว ไม่วาดใหม่) — ต้องมี master vector
2. App icon / maskable / favicon / OG image: สร้างจาก concept, ตรวจ safe zone แล้ว แต่ยังไม่ใช่ไฟล์ store ที่รับรอง
3. ไอคอน 13 คีย์ที่เปลี่ยนสีจากชุดเก่า (ดูข้อ 5)
4. ภาพ `hero-athletes.webp` / `sponsor-bottle.webp` เปลี่ยนโทนพื้นหลังเป็นม่วง — ตรวจสิทธิ์ภาพ
5. ตรวจเครื่องหมายการค้า "FitPao" ก่อนใช้เชิงพาณิชย์
6. ฟอนต์ Barlow: SIL Open Font License 1.1 (แนบ `public/fonts/barlow/OFL.txt`) · Kanit มีอยู่ใน source เดิม
