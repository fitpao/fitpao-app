// แก้ข้อมูล by the admin (README 6.43): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldOf, inputValue, parsePatch, readCols, reasonIssue, show, tableOf, TABLES } from "./admin-data";

const form = (o: Record<string, string>) => (k: string) => (k in o ? o[k] : null);

test("only changed fields go in the patch, typed for the database", () => {
  const t = tableOf("session_packs")!;
  const row = { id: "k1", client_id: "c1", sessions: 10, refunded_sessions: 0, status: "paid", price_satang: 500000, total_satang: 520000, expires_on: "2026-12-31" };
  const r = parsePatch(t, form({ f_sessions: "12", f_refunded_sessions: "0", f_status: "paid", f_price_satang: "5,000", f_total_satang: "5200.50", f_expires_on: "2026-12-31" }), row);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.patches, { session_packs: { sessions: 12, total_satang: 520050 } });
});

test("the login e-mail is written apart from the profile", () => {
  const t = tableOf("profiles")!;
  const r = parsePatch(t, form({ f_full_name: "สมชาย ใจดี", f_phone: "", f_email: " New@Mail.com ", f_role: "client" }), { id: "u1", full_name: "สมชาย", phone: "081", email: "old@mail.com", role: "client" });
  assert.deepEqual(r.patches, { profiles: { full_name: "สมชาย ใจดี", phone: null }, auth_email: { email: "new@mail.com" } });
  assert.match(parsePatch(t, form({ f_email: "not-an-email" }), { email: "a@b.co" }).error ?? "", /อีเมล/);
});

test("wrong values are refused with the field's name", () => {
  const meals = tableOf("meals")!;
  assert.match(parsePatch(meals, form({ f_calories: "abc" }), {}).error ?? "", /พลังงาน/);
  assert.match(parsePatch(meals, form({ f_name: "" }), { name: "ข้าว" }).error ?? "", /ต้องกรอก/);
  assert.match(parsePatch(tableOf("gyms")!, form({ f_status: "deleted" }), {}).error ?? "", /ไม่ถูกต้อง/);
  assert.match(parsePatch(tableOf("payments")!, form({ f_amount_satang: "-5" }), {}).error ?? "", /บาท/);
});

test("lists, switches, times and numbers compare by value", () => {
  const gyms = tableOf("gyms")!;
  assert.deepEqual(parsePatch(gyms, form({ f_amenities: "ล็อกเกอร์, ที่จอดรถ ,", f_paused: "false" }), { amenities: ["ล็อกเกอร์", "ที่จอดรถ"], paused: false }).patches, {});
  assert.deepEqual(parsePatch(gyms, form({ f_amenities: "ล็อกเกอร์", f_paused: "true" }), { amenities: ["ล็อกเกอร์", "ที่จอดรถ"], paused: false }).patches, { gyms: { amenities: ["ล็อกเกอร์"], paused: true } });
  const os = tableOf("onsite_sessions")!;
  const at = "2026-11-20T03:00:00+00:00"; // 10:00 in Bangkok
  assert.equal(inputValue(os.fields[0], at), "2026-11-20T10:00");
  assert.deepEqual(parsePatch(os, form({ f_starts_at: "2026-11-20T10:00" }), { starts_at: at }).patches, {});
  assert.deepEqual(parsePatch(os, form({ f_starts_at: "2026-11-20T11:30" }), { starts_at: at }).patches, { onsite_sessions: { starts_at: "2026-11-20T04:30:00.000Z" } });
  const body = tableOf("body_logs")!;
  assert.deepEqual(parsePatch(body, form({ f_weight_kg: "70.50" }), { weight_kg: "70.5" }).patches, {});
  assert.deepEqual(parsePatch(tableOf("client_intakes")!, form({ f_meals_per_day: "4" }), { meals_per_day: 3 }).patches, { client_intakes: { meals_per_day: 4 } });
});

test("showing values and the field list", () => {
  assert.equal(show(fieldOf("payments", "amount_satang"), 129900), "฿1,299");
  assert.equal(show(fieldOf("gyms", "partner"), true), "ใช่");
  assert.equal(show(fieldOf("profiles", "role"), "trainer"), "เทรนเนอร์");
  assert.equal(fieldOf("auth_email", "email")?.two, true);
  assert.equal(inputValue(fieldOf("payments", "amount_satang")!, 129950), "1299.5");
  assert.ok(!readCols(tableOf("profiles")!).includes("email"), "the e-mail is read from Auth, not the table");
  assert.ok(reasonIssue("สั้น") && !reasonIssue("ลูกค้าแจ้ง เคส #1042"));
  // money, roles, a payment's state are always held for a second admin
  for (const t of TABLES) for (const f of t.fields) if (f.type === "money") assert.ok(f.two, `${t.key}.${f.k}`);
});
