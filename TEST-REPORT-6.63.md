# FitPao 6.63 — Test Report

วันที่ทดสอบ: 29 พ.ย. 2026 · Node 22.23.5 · npm 10.9.9 · `npm ci` จาก `package-lock.json` เดิม (ไม่เพิ่ม/ลบ dependency)

## 1. คำสั่งทดสอบตาม README (รันกับโค้ด 6.63 ชุดสุดท้าย)
| คำสั่ง | 6.61 | 6.63 |
| --- | --- | --- |
| `npm run typecheck` | ผ่าน | ผ่าน |
| `npm run test:logic` | 235/235 | 235/235 |
| `npm run test:db` (Postgres จริงผ่าน embedded-postgres: migrations + RLS) | 1,072 PASS / 0 FAIL | 1,072 PASS / 0 FAIL |
| `npm run test:security` | 13 PASS / 0 FAIL | 13 PASS / 0 FAIL |
| `npm run build` | — | ผ่าน · 150 รายการ เท่ากับ 6.61 ต่างเพียง `/icon.svg` → `/icon.png` (จาก 6.62) |

## 2. ตรวจอัตโนมัติทุกหน้า: 130 route × 3 ความกว้าง (320 / 390 / 1366 px) = 390 หน้าจอ
| รายการ | 6.61 | 6.62 | 6.63 |
| --- | --- | --- | --- |
| axe: contrast ไม่ถึง WCAG AA | 88 จุด / 75 หน้า | 0 | **0** |
| axe: ช่องกรอกไม่มีชื่อ (label) | 30 จุด / 10 หน้า | 30 / 10 | **0** |
| axe: ขนาดจุดกด, ชื่อปุ่ม/ลิงก์, รูป, ARIA | 0 | 0 | 0 |
| เลื่อนแนวนอนเกินจอ (รวม 320 px) | 0 | 0 | 0 |
| ตัวหนังสือถูกตัดหาย | 0 | 0 | 0 |
| คำไทยตกบรรทัดเหลือ 1–2 ตัวอักษร (320 / 390 / 1366) | 57 / 35 / 10 | 38 / 22 / 8 | 31 / 12 / 7 |

คำไทยตกบรรทัดที่เหลือ 50 จุด ส่วนใหญ่อยู่ที่ 320 px ในข้อความยาวของเอกสารกฎหมาย หน้าตั้งค่าแอดมิน และป้ายสั้นในการ์ด KPI ตัวตรวจนี้นับรวมกรณีที่ข้อความต่อจากลิงก์หรือตัวหนา ซึ่งไม่ได้ผิด จึงนับเกินกว่าจุดที่อ่านแล้วสะดุดจริง

## 3. หน้าจอ: สถานะ ปลายทาง และหัวข้อ เทียบ 6.61
ภาพหน้าจอ 260 ภาพ (มือถือ 390 + เดสก์ท็อป 1366) ทั้ง 6.61 และ 6.63 ใน sandbox ที่แทน Supabase ด้วยข้อมูลจำลอง (ไม่อยู่ใน source ที่ส่ง)
- สถานะ HTTP, redirect และ H1 ตรงกัน **260/260**
- JavaScript error ในเบราว์เซอร์: 0
- ภาพ 6.61 ใน sandbox ใช้ฟอนต์สำรองของเครื่อง เพราะ sandbox เรียก Google Fonts ไม่ได้ (6.61 โหลดฟอนต์จาก Google) — ฟอนต์บนเว็บจริงของ 6.61 จึงต่างจากในภาพเล็กน้อย

| ส่วน | Route | role | HTTP (มือถือ/เดสก์ท็อป) | ผลใน sandbox | ก่อน/หลัง | axe (3 ขนาด) | เลื่อนเกินจอ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Auth/Shared | `/forgot-password` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/login` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/register` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/reset-password` | ไม่ล็อกอิน | 200 / 200 | แสดงผล → /forgot-password | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/ai-images/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/ai-images` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/audit` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/cases/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/cases` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/data` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/exercises` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/gyms/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/gyms` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/onsite` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/packages` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/payments` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/payouts` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/pdpa` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/pricing` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/profile-requests` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/promo` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/quests` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/revenue` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/reviews` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/settings` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/trainers` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/users/[id]/health` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/users/[id]` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/users` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/wellness/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/wellness/billing/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/wellness/billing` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Admin | `/admin/wellness` | admin | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/account` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/account/privacy` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/athlete` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/billing` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/billing/pay/[paymentId]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/body` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/chat/coach` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/chat/gym/[trainerId]` | client | 200 / 200 | แสดงผล → /client/chat | ตรงกัน | 0 | ไม่มี |
| Client | `/client/chat` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/deals` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/find/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/find` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/form-check/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/form-check` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/gyms/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/gyms` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/gyms/passes` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/intake` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/meals` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/notify` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/online` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/onsite` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/onsite/session/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/quests/in/[token]` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/quests` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/reports/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/reports` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/supplements` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/wallet` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/wellness/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Client | `/client/wellness` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Client | `/client/workouts` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/coach/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/info` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/money` | gym | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym` | gym | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/promo` | gym | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/quests` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/quests/screen` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/sales` | gym | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Gym | `/gym/sell` | gym | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/legal/[kind]` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/legal/accept` | client | 200 / 200 | แสดงผล → /client | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/legal` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/onsite/checkin/[code]` | client | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/onsite/o/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/pay/ad/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/pay/gym/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/pay/pack/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/pending` | trainer | 200 / 200 | แสดงผล → /trainer | ตรงกัน | 0 | ไม่มี |
| Provider | `/provider/history` | provider | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Provider | `/provider/invoice/[id]` | provider | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Provider | `/provider` | provider | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/receipt/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Auth/Shared | `/suspended` | client | 200 / 200 | แสดงผล → /client | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/account` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/account/privacy` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/chat/[clientId]` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/chat/gym/[clientId]` | trainer | 200 / 200 | แสดงผล → /trainer/chat/c0000000-0000-4000-8000-000000000001 | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/chat` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/athlete` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/intake` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/meal-plans/new` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/programs/new` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/report` | trainer | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/supplements` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/clients/[clientId]/workouts/[workoutId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/earnings` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/form-checks/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/form-checks` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/gyms/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/gyms` | trainer | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/notify` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/assess/[clientId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/checkin/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/clients/[clientId]/meals/new` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/clients/[clientId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/promo` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/reviews` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/sell` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/setup` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/onsite/verify` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/pick` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/planner/[clientId]` | trainer | 200 / 200 | แสดงผล → /trainer/clients/c0000000-0000-4000-8000-000000000001#meals | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/prices` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/profile` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/rank` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/tools/card` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/tools/forms/[key]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/tools` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |
| Trainer | `/trainer/tools/profile` | trainer | 200 / 200 | แสดงผล | ตรงกัน | 0 | ไม่มี |

404 = หน้าที่ต้องมี id จริง (sandbox ส่ง id จำลอง ระบบตอบ "ไม่พบหน้านี้" ตามเดิม) · error = ข้อมูลจำลองไม่ครบสำหรับหน้านั้น เกิดเหมือนกันใน 6.61

## 4. ยังไม่ได้ทดสอบ (ต้องใช้ Supabase project และบริการจริง บน staging)
login/logout จริง, captcha Turnstile, redirect `next`, ลืม/ตั้งรหัสผ่านทางอีเมล, สมัครสมาชิก, RLS ขณะใช้งาน, สวิตช์ฟีเจอร์ทุกแบบ, แพ็กเกจ/การชำระเงิน/webhook, push notification, สแกน QR ด้วยกล้อง, ติดตั้ง PWA และการล้างแคชบนมือถือจริง, คีย์บอร์ดมือถือ, screen reader, เครื่อง iOS/Android จริง
