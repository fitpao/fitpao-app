// เหมารายเดือน at a gym and how long packs last (README 6.34): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { atBangkok, bookedDays, bookingError, leftText, monthsStarted, packExpiry, packLabel, packParts, planFromValue, planOfRow, planValue, quoteMonthly, refundableLeft, refundAmount, sessionsLeft, startsForPack, validText } from "./onsite";
import { checkOwnMonthly, defaultPricing, monthlyPrice, packValidDays, parsePlans, parsePricing, planPrice, priceAskError, priceAskStillOk } from "./pricing";

const cfg = defaultPricing();
const NOW = atBangkok("2026-11-13", 600); // Friday 10:00 Bangkok

test("the admin sets the plans: months and % off, added, edited and removed; a bad row is dropped", () => {
  assert.deepEqual(cfg.monthly.plans.map((p) => p.months), [1, 3, 6], "1, 3 and 6 months to start with");
  const c = parsePricing({ monthly: { plans: [{ months: 12, off: 15 }, { months: 1, off: 0 }, { months: 1, off: 5 }, { months: 13, off: 0 }, { months: 2, off: 80 }] } });
  assert.deepEqual(c.monthly.plans, [{ months: 1, off: 0 }, { months: 12, off: 15 }], "sorted, one per length, 1–12 months, at most 50% off");
  assert.deepEqual(parsePricing({ monthly: { plans: [] } }).monthly.plans, cfg.monthly.plans, "no plans stored = the defaults (switch monthly off instead)");
  assert.equal(parsePlans(Array.from({ length: 9 }, (_, i) => ({ months: i + 1, off: 0 }))).length, 6, "six plans at most");
  assert.equal(parsePricing({ monthly: { on: false } }).monthly.on, false);
  const m = parsePricing({ monthly: { min: 500000, max: 100000 } }).monthly;
  assert.ok(m.max >= m.min, "the most is never below the least");
});

test("the monthly price: the admin's special one, own from Gold up, else the rank's standard", () => {
  assert.deepEqual(monthlyPrice(cfg, "silver", 1500000, null), { perMonth: cfg.monthly.standard.silver, source: "standard" }, "Silver can't set their own");
  assert.deepEqual(monthlyPrice(cfg, "gold", 1500000, null), { perMonth: 1500000, source: "own" });
  assert.deepEqual(monthlyPrice(cfg, "bronze", null, 900000), { perMonth: 900000, source: "admin" }, "an approved request");
  assert.equal(planPrice(1000000, { months: 3, off: 5 }), 2850000, "฿10,000 × 3 less 5% = ฿28,500");
  assert.equal(planPrice(333333, { months: 1, off: 0 }), 333300, "to the baht");
  assert.equal(checkOwnMonthly(cfg, 1500000), null);
  assert.match(checkOwnMonthly(cfg, cfg.monthly.min - 100)!, /ราคาเหมาเดือน/);
  assert.match(checkOwnMonthly(cfg, cfg.monthly.max + 100)!, /ราคาเหมาเดือน/);
});

test("a monthly plan's quote: the trainer's plan price + the gym's membership for the months (README 6.39)", () => {
  const q = quoteMonthly(cfg, "gold", null, null, 3, 349000)!;
  assert.equal(q.kind, "monthly");
  assert.equal(q.sessions, 3, "months are kept where sessions go");
  assert.equal(q.price, planPrice(cfg.monthly.standard.gold, { months: 3, off: 5 }));
  assert.equal(q.member, 349000, "the gym's 3-month membership");
  assert.equal(q.venue, 0, "no entry per session: the client is a member");
  assert.equal(q.total, q.price + 349000);
  assert.equal(q.travel, 0, "never at the client's place");
  assert.equal(q.planOff, 5);
  assert.equal(quoteMonthly(cfg, "gold", null, null, 3, 0)!.total, q.price, "a member already (or a gym outside the app): the trainer's part only");
  assert.equal(quoteMonthly(cfg, "gold", null, null, 2, 0), null, "a length the admin doesn't sell");
  assert.equal(quoteMonthly({ ...cfg, monthly: { ...cfg.monthly, on: false } }, "gold", null, null, 1, 0), null, "monthly plans switched off");
});

test("plans in forms and rows", () => {
  const months = cfg.monthly.plans.map((p) => p.months);
  const sizes = cfg.session.packs.map((p) => p.sessions);
  assert.deepEqual(planFromValue("m3", sizes, months), { kind: "monthly", months: 3 });
  assert.deepEqual(planFromValue("10", sizes, months), { kind: "pack", sessions: 10 });
  assert.deepEqual(planFromValue("50", sizes, months), { kind: "pack", sessions: 50 }, "the admin's bigger packs (README 6.36)");
  assert.equal(planFromValue("m2", sizes, months), null, "not on sale");
  assert.equal(planFromValue("m3", sizes, []), null, "monthly switched off");
  assert.equal(planFromValue("5", sizes, months), null, "a size the admin doesn't sell");
  assert.equal(planFromValue("m3x", sizes, months), null);
  assert.equal(planFromValue("1e1", sizes, months), null);
  assert.equal(planValue({ kind: "monthly", months: 6 }), "m6");
  assert.deepEqual(planOfRow({ kind: "monthly", sessions: 6 }), { kind: "monthly", months: 6 });
  assert.equal(packLabel({ kind: "monthly", sessions: 3 }), "เหมา 3 เดือน");
  assert.equal(packLabel({ kind: "trial", sessions: 1 }), "ทดลอง 1 ครั้ง");
  assert.equal(packLabel({ kind: "pack", sessions: 10 }), "แพ็ก 10 ครั้ง");
});

test("how long it lasts: packs by the admin's days, monthly plans to the end of the last month", () => {
  assert.equal(packValidDays(cfg, 1), 14, "shorter by default (README 6.35): trainers want packs used and renewed");
  assert.equal(packValidDays(cfg, 10), 45);
  assert.equal(packValidDays(cfg, 20), 90);
  const c = parsePricing({ session: { packs: [{ sessions: 1, off: 0, days: 14 }, { sessions: 10, off: 5, days: 60 }, { sessions: 20, off: 10, days: 120 }] } });
  assert.equal(packExpiry(c, { kind: "pack", sessions: 10 }, "2026-11-13"), "2027-01-11", "60 days counting the day paid");
  assert.equal(packExpiry(c, { kind: "trial", sessions: 1 }, "2026-11-13"), "2026-11-26");
  assert.equal(parsePricing({ session: { valid10: 0 } }).session.packs[1].days, 45, "an old config: never less than a day");
  assert.equal(packExpiry(cfg, { kind: "monthly", sessions: 1 }, "2026-11-13"), "2026-12-12");
  assert.equal(packExpiry(cfg, { kind: "monthly", sessions: 3 }, "2026-11-30"), "2027-02-27", "Feb is short: to the 28th less a day");
  assert.equal(packExpiry(cfg, { kind: "monthly", sessions: 6 }, "2026-11-13"), "2027-05-12");
  assert.match(validText(c, { kind: "pack", sessions: 20 }), /120 วัน/);
  assert.match(validText(cfg, { kind: "monthly", sessions: 3 }), /3 เดือน.*วันละ 1 ครั้ง/);
});

test("booking a monthly plan: no count, once a day, until it ends", () => {
  const k = { kind: "monthly", sessions: 3, refunded_sessions: 0, status: "paid", expires_on: "2026-12-12" };
  const tomorrow9 = atBangkok("2026-11-14", 9 * 60), tomorrow18 = atBangkok("2026-11-14", 18 * 60);
  assert.equal(sessionsLeft(k, 40), Number.POSITIVE_INFINITY, "no count limit");
  assert.equal(bookingError(k, 40, tomorrow9, NOW, true, new Set()), null);
  const days = bookedDays([{ starts_at: new Date(tomorrow9).toISOString(), status: "booked" }, { starts_at: new Date(atBangkok("2026-11-15", 600)).toISOString(), status: "canceled" }]);
  assert.match(bookingError(k, 1, tomorrow18, NOW, true, days)!, /วันละ 1 ครั้ง/, "a second session the same day");
  assert.equal(bookingError(k, 1, atBangkok("2026-11-15", 18 * 60), NOW, true, days), null, "a day whose session was canceled in time is free");
  assert.match(bookingError({ ...k, expires_on: "2026-11-20" }, 0, atBangkok("2026-11-21", 600), NOW, true, new Set())!, /หมดอายุ/);
  assert.match(bookingError({ ...k, refunded_sessions: 3 }, 0, tomorrow9, NOW, true, new Set())!, /คืนเงินแล้ว/);
  assert.match(leftText(k, 12), /วันละ 1 ครั้ง/);
  assert.equal(leftText({ ...k, kind: "pack", sessions: 10 }, 3), "เหลือ 7/10 ครั้ง");
});

test("a price request may ask for a monthly price: not below the rank's standard, not above the cap", () => {
  const now = { rate: cfg.session.standard.silver.rate, trial: cfg.session.standard.silver.trial, monthly: cfg.monthly.standard.silver };
  const ask = { rate: now.rate, trial: now.trial, monthly: now.monthly + 200000, reason: "รับลูกค้าเหมาเดือนละ 10,000 มา 2 ปี", files: [{ name: "สลิป", path: "t/1.jpg" }] };
  assert.equal(priceAskError(cfg, "silver", "Silver", now, ask), null, "only the monthly price changes");
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, monthly: now.monthly - 100 })!, /ราคาเหมาเดือนต่ำกว่าราคากลาง/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, monthly: cfg.monthly.max + 100 })!, /ราคาเหมาเดือนสูงสุด/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, monthly: now.monthly })!, /เท่าที่ใช้อยู่/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, monthly: 12345.5 })!, /เป็นตัวเลข/);
  assert.equal(priceAskStillOk(cfg, "silver", ask), true);
  const raised = { ...cfg, monthly: { ...cfg.monthly, standard: { ...cfg.monthly.standard, silver: ask.monthly + 100 } } };
  assert.equal(priceAskStillOk(raised, "silver", ask), false, "the admin raised the standard meanwhile");
  assert.equal(priceAskStillOk(cfg, "silver", { rate: now.rate, trial: now.trial }), true, "a request without a monthly price");
});

test("the times offered for a monthly plan skip days that already have a session and days after it ends", () => {
  const k = { id: "k1", kind: "monthly", sessions: 1, refunded_sessions: 0, status: "paid", expires_on: "2026-11-15" };
  const starts = [atBangkok("2026-11-14", 9 * 60), atBangkok("2026-11-14", 17 * 60), atBangkok("2026-11-15", 9 * 60), atBangkok("2026-11-16", 9 * 60)];
  const booked = [{ pack_id: "k1", starts_at: new Date(atBangkok("2026-11-14", 12 * 60)).toISOString(), status: "booked" }, { pack_id: "other", starts_at: new Date(atBangkok("2026-11-15", 12 * 60)).toISOString(), status: "booked" }];
  assert.deepEqual(startsForPack(k, starts, booked), [atBangkok("2026-11-15", 9 * 60)], "the 14th is taken, the 16th is after the end; another pack's session doesn't count");
  assert.equal(startsForPack({ ...k, kind: "pack", sessions: 10 }, starts, booked).length, 3, "a pack: only the end date limits the days");
});

test("refunds of a monthly plan: months not started yet, the money by month", () => {
  assert.equal(monthsStarted("2026-11-13", 3, "2026-11-13"), 1, "the first month starts the day it is paid");
  assert.equal(monthsStarted("2026-11-13", 3, "2026-12-12"), 1);
  assert.equal(monthsStarted("2026-11-13", 3, "2026-12-13"), 2);
  assert.equal(monthsStarted("2026-11-13", 3, "2027-06-01"), 3);
  const k = { kind: "monthly", sessions: 3, refunded_sessions: 0, paid_at: "2026-11-13T03:00:00Z", price_satang: 2850000, venue_fee_satang: 150000 };
  assert.equal(refundableLeft(k, 25, "2026-11-20"), 2, "sessions used don't matter, months do");
  assert.equal(refundableLeft({ ...k, refunded_sessions: 2 }, 0, "2026-11-20"), 0);
  assert.equal(refundableLeft({ kind: "pack", sessions: 10, refunded_sessions: 1, paid_at: k.paid_at }, 4, "2026-11-20"), 5, "a pack: sessions not used or booked");
  assert.equal(refundAmount(k, 2), 1900000 + 300000, "two thirds of the trainer's part + two months of entry");
  assert.deepEqual(packParts({ ...k, refunded_sessions: 2 }), { trainer: 950000, venue: 150000, travel: 0 }, "what stays: one month");
});
