// ยิมพาร์ทเนอร์ rules: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bangkokDate, canBuy, cardPaysOffAt, checkProduct, cleanCode, CODE_ALPHABET, gymWallet, isMember, memberFor, net, newCode, scanDecision, trainerAccess, validity } from "./gym";
import { defaultPricing } from "./pricing";
import { groupAccount, keyFrom, seal, unseal } from "./payouts/seal";

const cfg = defaultPricing();

test("products: each kind's rules and the admin's price limits", () => {
  const p = (o: object) => ({ kind: "member" as const, name: "สมาชิก 1 เดือน", price_satang: 120000, days: 30, entries: null, ...o });
  assert.equal(checkProduct(p({}), cfg), null);
  assert.match(checkProduct(p({ name: "x" }), cfg)!, /2–60/);
  assert.match(checkProduct(p({ days: 3 }), cfg)!, /7–400/, "a membership runs a week or more");
  assert.match(checkProduct(p({ price_satang: 10000 }), cfg)!, /อย่างน้อย ฿300/, "membership minimum from /admin/pricing");
  assert.equal(checkProduct(p({ kind: "day", price_satang: 15000, days: 30, entries: 1 }), cfg), null);
  assert.match(checkProduct(p({ kind: "day", price_satang: 400000, days: 30 }), cfg)!, /฿20–฿3,000/, "day pass within the admin's range");
  assert.match(checkProduct(p({ kind: "pt", price_satang: 900000, days: 90, entries: 0 }), cfg)!, /1–100/);
  assert.equal(checkProduct(p({ kind: "pt", price_satang: 900000, days: 90, entries: 10 }), cfg), null);
  assert.match(checkProduct(p({ kind: "trainer", days: 7 }), cfg)!, /30–400/, "a trainer pass is at least a month");
  assert.match(checkProduct(p({ price_satang: 1200.5 }), cfg)!, /ราคา/);
});

test("who may buy what", () => {
  assert.equal(canBuy("day", "client", "closed"), null, "anyone can buy a day pass, whatever the trainer policy");
  assert.equal(canBuy("member", "trainer", "member"), null, "(ก) a trainer just buys a membership");
  assert.match(canBuy("trainer", "client", "pass")!, /สำหรับเทรนเนอร์/);
  assert.equal(canBuy("trainer", "trainer", "pass"), null, "(ข) trainers buy the gym's trainer pass");
  assert.match(canBuy("trainer", "trainer", "member")!, /ไม่ต้องซื้อบัตรเทรนเนอร์/);
  assert.match(canBuy("trainer", "trainer", "closed")!, /ไม่รับเทรนเนอร์ข้างนอก/, "(ค) closed");
  assert.match(canBuy("pt", "trainer", "member")!, /สำหรับลูกค้า/);
  assert.match(canBuy("day", "admin", "member")!, /ผู้ดูแล/);
});

test("dates: memberships queue after the running one; day passes and PT start today", () => {
  assert.deepEqual(validity("member", 30, "2026-11-13"), { starts_on: "2026-11-13", ends_on: "2026-12-12" });
  assert.deepEqual(validity("member", 30, "2026-11-13", ["2026-11-20", "2026-11-01", null]), { starts_on: "2026-11-21", ends_on: "2026-12-20" }, "renewing early adds on, nothing is lost");
  assert.deepEqual(validity("trainer", 30, "2026-11-13", ["2026-11-13"]), { starts_on: "2026-11-14", ends_on: "2026-12-13" }, "ending today still counts as running");
  assert.deepEqual(validity("day", 30, "2026-11-13", ["2026-12-31"]), { starts_on: "2026-11-13", ends_on: "2026-12-12" }, "day passes never queue");
  assert.deepEqual(validity("pt", 1, "2026-12-31"), { starts_on: "2026-12-31", ends_on: "2026-12-31" });
});

test("the counter: what a scan does", () => {
  const today = "2026-11-13";
  const now = Date.parse("2026-11-13T10:00:00+07:00");
  const o = (x: object) => ({ kind: "day" as const, status: "paid" as const, starts_on: today, ends_on: "2026-12-12", entries_total: 1, entries_used: 0, ...x });
  assert.deepEqual(scanDecision(o({}), today, null, now), { ok: true, useEntry: true, title: "บัตรรายวันใช้ได้", detail: "ใช้วันนี้" });
  assert.equal(scanDecision(o({ entries_used: 1 }), today, "2026-11-13T08:00:00+07:00", now).ok, true, "back in the same day is fine…");
  assert.equal((scanDecision(o({ entries_used: 1 }), today, "2026-11-13T08:00:00+07:00", now) as { useEntry: boolean }).useEntry, false, "…without using it again");
  assert.equal(scanDecision(o({ entries_used: 1 }), today, "2026-11-12T20:00:00+07:00", now).ok, false, "a used day pass doesn't work the next day");
  assert.equal(scanDecision(o({ status: "pending" }), today, null, now).ok, false);
  assert.equal(scanDecision(o({ status: "refunded" }), today, null, now).title, "คืนเงินแล้ว");
  assert.equal(scanDecision(o({ ends_on: "2026-11-12" }), today, null, now).title, "หมดอายุแล้ว");
  assert.equal(scanDecision(o({ kind: "member", starts_on: "2026-11-20", entries_total: null }), today, null, now).title, "ยังไม่ถึงวันเริ่ม", "a queued renewal isn't live yet");
  const m = scanDecision(o({ kind: "member", entries_total: null }), today, "2026-11-13T09:59:00+07:00", now);
  assert.ok(m.ok && !m.useEntry, "members come and go");
  const pt = (used: number, last: string | null) => scanDecision(o({ kind: "pt", entries_total: 10, entries_used: used }), today, last, now);
  assert.deepEqual(pt(3, null), { ok: true, useEntry: true, title: "PT ครั้งที่ 4/10", detail: "เหลือ 6 ครั้งหลังเช็คอินนี้" });
  assert.equal(pt(3, "2026-11-13T09:30:00+07:00").title, "เพิ่งเช็คอินไปแล้ว", "a double tap within an hour isn't a second session");
  assert.equal(pt(3, "2026-11-13T08:30:00+07:00").ok, true, "after an hour it is");
  assert.equal(pt(10, null).title, "ครบจำนวนครั้งแล้ว");
  assert.equal(bangkokDate("2026-11-12T18:30:00Z"), "2026-11-13", "after 01:00 UTC+7 midnight is the next Bangkok day");
});

test("codes: easy to read out, and what scanners type comes back clean", () => {
  let i = 0;
  const code = newCode(() => i++ % CODE_ALPHABET.length);
  assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/);
  assert.equal(/[01OI]/.test(CODE_ALPHABET), false);
  assert.equal(cleanCode(" abcd-2345 "), "ABCD2345");
  assert.equal(cleanCode("https://fitpao.example/pass?c=ABCD2345"), "ABCD2345", "a QR link works too");
  assert.equal(cleanCode("ABCD0123"), null, "0/1 never appear in codes");
  assert.equal(cleanCode("ABC"), null);
});

test("outside trainers: a card, the gym's own, or the day pass per session from their pay (README 6.39)", () => {
  const today = "2026-11-13";
  const mem = { kind: "member" as const, status: "paid" as const, starts_on: "2026-11-01", ends_on: "2026-11-30" };
  const pass = { ...mem, kind: "trainer" as const };
  const gym = (trainer_policy: "member" | "pass" | "closed") => ({ partner: true, trainer_policy, venue_fee_satang: 15000 });
  assert.deepEqual(trainerAccess({ partner: false, trainer_policy: "closed" }, [], today), { ok: true, fee: 0, until: null, staff: false }, "gyms outside the app: the trainer arranges it");
  assert.deepEqual(trainerAccess(gym("member"), [mem], today), { ok: true, fee: 0, until: "2026-11-30", staff: false }, "(ก) a member: nothing more");
  assert.equal(trainerAccess(gym("member"), [pass], today).fee, 0, "a trainer pass also counts under (ก)");
  assert.deepEqual(trainerAccess(gym("member"), [{ ...mem, ends_on: "2026-11-12" }], today), { ok: true, fee: 15000, until: null, staff: false }, "expired: still bookable, the day pass a session");
  assert.equal(trainerAccess(gym("pass"), [mem], today).fee, 15000, "(ข) a membership isn't the trainer pass: the day pass");
  assert.equal(trainerAccess(gym("pass"), [pass], today).fee, 0);
  assert.equal(trainerAccess(gym("pass"), [{ ...pass, status: "refunded" as const }], today).fee, 15000);
  assert.equal(trainerAccess(gym("closed"), [pass], today).ok, false, "(ค) nobody from outside");
  assert.deepEqual(trainerAccess(gym("closed"), [], today, true), { ok: true, fee: 0, until: null, staff: true }, "…but the gym's own trainers");
  assert.equal(trainerAccess(gym("member"), [], today, true).fee, 0, "the gym's own pay no entry");
  assert.equal(trainerAccess({ ...gym("member"), paused: true }, [], today).fee, 0, "a gym that paused in-app sales: nothing in the app");
  assert.equal(cardPaysOffAt(15000, { price_satang: 129000, days: 30 }), 9, "more than 9 sessions a month: the card costs less");
  assert.equal(cardPaysOffAt(0, { price_satang: 129000, days: 30 }), null);
});

test("a monthly plan's membership: the gym's own price for the months (README 6.39)", () => {
  const p = (id: string, days: number, price: number, active = true) => ({ id, kind: "member" as const, name: `${days} วัน`, price_satang: price, days, active });
  const ps = [p("m1", 30, 129000), p("m3", 90, 349000), p("m12", 365, 1190000), p("off", 180, 100, false)];
  assert.equal(memberFor(ps, 3)!.price, 349000, "its 3-month membership");
  assert.equal(memberFor(ps, 3)!.productId, "m3");
  assert.equal(memberFor(ps, 12)!.price, 1190000, "12 months (365 days)");
  assert.equal(memberFor(ps, 6)!.price, 129000 * 6, "no 6-month one (on sale): 1 month × 6");
  assert.equal(memberFor([p("m2", 60, 240000)], 3)!.price, 360000, "only a 2-month card: its price a day × 90");
  assert.equal(memberFor([], 1), null, "sells no membership: no monthly plans there");
  assert.equal(memberFor([{ ...p("d", 1, 15000), kind: "day" as const }], 1), null, "a day pass isn't a membership");
  const today = "2026-11-13";
  assert.equal(isMember([{ kind: "member", status: "paid", starts_on: "2026-11-01", ends_on: "2026-11-30" }], today), true);
  assert.equal(isMember([{ kind: "trainer", status: "paid", starts_on: "2026-11-01", ends_on: "2026-11-30" }], today), false, "a trainer pass isn't a client's membership");
  assert.equal(isMember([{ kind: "member", status: "refunded", starts_on: "2026-11-01", ends_on: "2026-11-30" }], today), false);
});

test("the gym's wallet matches the database's gym_balance()", () => {
  const now = Date.parse("2026-11-13T12:00:00Z");
  const paid = (price: number, daysAgo: number, status = "paid") => ({ status: status as "paid", price_satang: price, fee_pct: 15, hold_days: 3, paid_at: new Date(now - daysAgo * 86_400_000).toISOString() });
  const w = gymWallet([paid(15000, 5), paid(120000, 0), paid(50000, 10, "refunded")], [{ status: "processing", amount_satang: 5000 }, { status: "failed", amount_satang: 99999 }], now);
  assert.equal(net(15000, 15), 12750);
  assert.deepEqual(w, { available: 7750, pending: 102000, gross: 135000, fees: 20250, processing: 5000, paidOut: 0 });
  assert.equal(gymWallet([paid(15000, 5)], [{ status: "paid", amount_satang: 20000 }], now).available, 0, "never below zero");
});

test("bank numbers are sealed for the admin's transfer and only open with the right key", () => {
  const key = keyFrom(Buffer.alloc(32, 7).toString("base64"))!;
  const s = seal("1234567890", key);
  assert.match(s, /^v1:/);
  assert.notEqual(seal("1234567890", key), s, "a fresh IV each time");
  assert.equal(s.includes("1234567890"), false);
  assert.equal(unseal(s, key), "1234567890");
  assert.equal(unseal(s, keyFrom(Buffer.alloc(32, 8).toString("base64"))!), null, "wrong key: nothing, not a wrong number");
  assert.equal(unseal(s.slice(0, -4) + "AAAA", key), null, "tampered: nothing");
  assert.equal(unseal(null, key), null);
  assert.equal(keyFrom("short"), null, "the key must be 32 bytes");
  assert.equal(keyFrom(undefined), null);
  assert.equal(groupAccount("1234567890"), "123-4-56789-0");
});
