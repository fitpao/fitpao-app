# FitPao 6.62 — Test Report

วันที่ทดสอบ: 28 พ.ย. 2026 · Node 22.23.5 · npm 10.9.9 · ติดตั้งด้วย `npm ci` จาก `package-lock.json` เดิม (ไม่เพิ่ม/ลบ dependency)

## 1. คำสั่งทดสอบตาม README (รันจริงทั้ง baseline 6.61 และ 6.62)
| คำสั่ง | 6.61 | 6.62 | หมายเหตุ |
| --- | --- | --- | --- |
| `npm run typecheck` | ผ่าน | ผ่าน | |
| `npm run test:logic` | 235/235 | 235/235 | |
| `npm run test:db` | 1,072 PASS / 0 FAIL | 1,072 PASS / 0 FAIL | Postgres จริงผ่าน embedded-postgres (migrations + RLS) |
| `npm run test:security` | 13 PASS / 0 FAIL | 13 PASS / 0 FAIL | |
| `npm run build` | — | ผ่าน | 150 รายการ เท่ากับ 6.61 ต่างเพียง `/icon.svg` → `/icon.png` |

ระหว่างทำ `test:logic` ล้ม 1 ข้อหลังแก้ preset ภาพ AI (test ตรวจว่าคำสั่งขึ้นต้นด้วย "Soft 3D clay-style icon") แก้ที่ข้อความให้ขึ้นต้นเหมือนเดิม ไม่ได้แก้ test

## 2. ตรวจหน้าจอทุก route (130 page.tsx × มือถือ 390×844 + เดสก์ท็อป 1366×900)
วิธี: build ทั้ง 6.61 และ 6.62 ใน sandbox ที่แทน Supabase ด้วยข้อมูลจำลอง (ลูกค้า เทรนเนอร์ แอดมิน เจ้าของยิม ผู้ให้บริการ Wellness; ไม่ใช่ข้อมูลลูกค้าจริง และ sandbox ไม่อยู่ใน source ที่ส่ง) แล้วเปิดทุก route ด้วย Chrome headless ตาม role
- ทั้ง 260 คู่: สถานะ HTTP, ปลายทาง redirect, หัวข้อ H1 **ตรงกันทุกรายการ** ระหว่าง 6.61 กับ 6.62
- JavaScript error ในเบราว์เซอร์: 0
- ภาพหน้าจอทั้งหมดอยู่ใน `FitPao-6.62-QA-screenshots.zip` (`after/` = 6.62, `before/` = 6.61, ชื่อไฟล์ `m-` มือถือ `d-` เดสก์ท็อป)

| ส่วน | Route | role | HTTP (มือถือ/เดสก์ท็อป) | ผลใน sandbox | ก่อน/หลัง |
| --- | --- | --- | --- | --- | --- |
| Auth/Shared | `/forgot-password` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/login` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/register` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/reset-password` | ไม่ล็อกอิน | 200 / 200 | แสดงผล → /forgot-password | ตรงกัน |
| Admin | `/admin/ai-images/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Admin | `/admin/ai-images` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/audit` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/cases/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Admin | `/admin/cases` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/data` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/exercises` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/gyms/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Admin | `/admin/gyms` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/onsite` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/packages` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/payments` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/payouts` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/pdpa` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/pricing` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/profile-requests` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/promo` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/quests` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/revenue` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/reviews` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/settings` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/trainers` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/users/[id]/health` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/users/[id]` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/users` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/wellness/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Admin | `/admin/wellness/billing/[id]` | admin | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Admin | `/admin/wellness/billing` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Admin | `/admin/wellness` | admin | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/account` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/account/privacy` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/athlete` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/billing` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/billing/pay/[paymentId]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/body` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/chat/coach` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/chat/gym/[trainerId]` | client | 200 / 200 | แสดงผล → /client/chat | ตรงกัน |
| Client | `/client/chat` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/deals` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/find/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/find` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/form-check/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/form-check` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/gyms/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/gyms` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/gyms/passes` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/intake` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/meals` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/notify` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/online` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/onsite` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/onsite/session/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/quests/in/[token]` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/quests` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/reports/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/reports` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/supplements` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/wallet` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/wellness/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Client | `/client/wellness` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Client | `/client/workouts` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/coach/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Gym | `/gym/info` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน |
| Gym | `/gym/money` | gym | 200 / 200 | แสดงผล | ตรงกัน |
| Gym | `/gym` | gym | 200 / 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/promo` | gym | 200 / 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/quests` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน |
| Gym | `/gym/quests/screen` | gym | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน |
| Gym | `/gym/sales` | gym | 200 / 200 | แสดงผล | ตรงกัน |
| Gym | `/gym/sell` | gym | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/legal/[kind]` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/legal/accept` | client | 200 / 200 | แสดงผล → /client | ตรงกัน |
| Auth/Shared | `/legal` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/onsite/checkin/[code]` | client | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/onsite/o/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Auth/Shared | `/` | ไม่ล็อกอิน | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/pay/ad/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Auth/Shared | `/pay/gym/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Auth/Shared | `/pay/pack/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Auth/Shared | `/pending` | trainer | 200 / 200 | แสดงผล → /trainer | ตรงกัน |
| Provider | `/provider/history` | provider | 200 / 200 | แสดงผล | ตรงกัน |
| Provider | `/provider/invoice/[id]` | provider | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Provider | `/provider` | provider | 200 / 200 | แสดงผล | ตรงกัน |
| Auth/Shared | `/receipt/[id]` | client | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Auth/Shared | `/suspended` | client | 200 / 200 | แสดงผล → /client | ตรงกัน |
| Trainer | `/trainer/account` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/account/privacy` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/chat/[clientId]` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/chat/gym/[clientId]` | trainer | 200 / 200 | แสดงผล → /trainer/chat/c0000000-0000-4000-8000-000000000001 | ตรงกัน |
| Trainer | `/trainer/chat` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/athlete` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/intake` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/meal-plans/new` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/programs/new` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/report` | trainer | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/supplements` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/clients/[clientId]/workouts/[workoutId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/earnings` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/form-checks/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/form-checks` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/gyms/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/gyms` | trainer | 500 / 500 | error (ข้อมูลจำลองไม่ครบ) | ตรงกัน |
| Trainer | `/trainer/notify` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/assess/[clientId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/onsite/checkin/[id]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/onsite/clients/[clientId]/meals/new` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/onsite/clients/[clientId]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/onsite` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/promo` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/reviews` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/sell` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/setup` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/onsite/verify` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/pick` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/planner/[clientId]` | trainer | 200 / 200 | แสดงผล → /trainer/clients/c0000000-0000-4000-8000-000000000001#meals | ตรงกัน |
| Trainer | `/trainer/prices` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/profile` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/rank` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/card` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/forms/[key]` | trainer | 404 / 404 | 404 (id จำลอง) | ตรงกัน |
| Trainer | `/trainer/tools` | trainer | 200 / 200 | แสดงผล | ตรงกัน |
| Trainer | `/trainer/tools/profile` | trainer | 200 / 200 | แสดงผล | ตรงกัน |

404 = หน้าที่ต้องมี id จริง (sandbox ส่ง id จำลอง ระบบตอบ "ไม่พบหน้านี้" ตามเดิม) · error = ข้อมูลจำลองไม่ครบสำหรับหน้านั้น เกิดเหมือนกันทั้ง 6.61 และ 6.62

## 3. Contrast (WCAG 2.1, คำนวณจากค่าสี)
| คู่สี | อัตราส่วน |
| --- | --- |
| ตัวหนังสือ `#17172B` บนขาว / พื้น `#F8F7FC` | 17.6 / 16.5 |
| ตัวหนังสือรอง `#625D78` บนขาว / พื้น / lavender | 6.3 / 5.9 / 5.5 |
| ม่วง `#7047EB` บนขาว, ขาวบนม่วง | 5.5 |
| ลิงก์ `#5030B5` บนขาว / บน `#F0EBFF` | 8.6 / 7.4 |
| Midnight บนไลม์ `#C7F36B` | 13.8 |
| ไลม์บนแถบม่วง (จุดที่สว่างที่สุด `#6A3FE3`) | 4.8 |
| เมนูข้างบน Deep Purple / ตัวรอง | 12.4 / 8.0 |
| เขียวบนเขียวอ่อน, แดงบนแดงอ่อน (สถานะ เดิม) | 5.1 / 4.8 |

## 4. ยังไม่ได้ทดสอบ (ต้องใช้ Supabase project และบริการจริง บน staging)
login/logout จริง, captcha Turnstile, redirect `next`, ลืม/ตั้งรหัสผ่านทางอีเมล, สมัครสมาชิก, RLS ขณะใช้งาน, สวิตช์ฟีเจอร์ทุกแบบ, แพ็กเกจ/การชำระเงิน/webhook Beam, push notification, สแกน QR ด้วยกล้อง, ติดตั้ง PWA และการล้างแคชบนมือถือจริง (sw v4), คีย์บอร์ดมือถือ, screen reader, เครื่อง iOS/Android จริง
