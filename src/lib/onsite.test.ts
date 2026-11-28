// เทรนเนอร์ที่ยิม rules: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { atBangkok, bangkok, bookingError, canCheckIn, canDispute, canReportAbsent, cancelOutcome, checkOwnPrice, checkSlots, freeStarts, inHours, packExpiry, packParts, quote, refundAmount, sessionsLeft, toMinute } from "./onsite";
import { defaultPricing, parsePricing } from "./pricing";

const cfg = defaultPricing();
// Friday 13 Nov 2026, 10:00 Bangkok
const NOW = atBangkok("2026-11-13", 600);

test("Bangkok time", () => {
  assert.deepEqual(bangkok(NOW), { date: "2026-11-13", minute: 600, dow: 5 });
  assert.deepEqual(bangkok(atBangkok("2026-11-15", 23 * 60 + 30)), { date: "2026-11-15", minute: 1410, dow: 7 });
  assert.equal(new Date(atBangkok("2026-11-14", 0)).toISOString(), "2026-11-13T17:00:00.000Z");
  assert.equal(toMinute("07:30"), 450);
  assert.ok(Number.isNaN(toMinute("7.30")));
});

test("weekly hours: on the half hour, at least an hour, no clash with another gym", () => {
  const other = [{ gym_id: "g2", dow: 1, start_min: 18 * 60, end_min: 21 * 60 }];
  assert.equal(checkSlots([{ dow: 1, start_min: 6 * 60, end_min: 10 * 60 }], other), null);
  assert.match(checkSlots([], other)!, /อย่างน้อย 1 วัน/);
  assert.match(checkSlots([{ dow: 1, start_min: 6 * 60 + 15, end_min: 10 * 60 }], other)!, /:30/);
  assert.match(checkSlots([{ dow: 2, start_min: 600, end_min: 630 }], other)!, /60 นาที/);
  assert.match(checkSlots([{ dow: 1, start_min: 17 * 60, end_min: 19 * 60 }], other)!, /ซ้อนกับเวลาที่ยิมอื่น/);
  assert.match(checkSlots([{ dow: 3, start_min: 360, end_min: 600 }, { dow: 3, start_min: 540, end_min: 720 }], [])!, /ซ้อนกัน/);
});

test("free start times skip busy hours, too-soon starts and other gyms", () => {
  const slots = [
    { gym_id: "g1", dow: 5, start_min: 9 * 60, end_min: 13 * 60 }, // Fri 9–13
    { gym_id: "g1", dow: 6, start_min: 7 * 60 + 30, end_min: 9 * 60 }, // Sat 7:30–9 → 8:00 only
    { gym_id: "g2", dow: 6, start_min: 10 * 60, end_min: 12 * 60 },
  ];
  const busy = [atBangkok("2026-11-13", 12 * 60 + 30)]; // a session at 12:30 blocks 12:00
  const s = freeStarts(slots, "g1", busy, NOW, 2, NOW).map((t) => `${bangkok(t).date} ${bangkok(t).minute / 60}`);
  assert.deepEqual(s, ["2026-11-13 11", "2026-11-14 8"], "Fri 10:00 too soon, 12:00 busy; Sat 8:00");
  assert.equal(inHours(slots, "g1", atBangkok("2026-11-14", 8 * 60)), true);
  assert.equal(inHours(slots, "g1", atBangkok("2026-11-14", 8 * 60 + 30)), false, "8:30 would end after 9:00");
  assert.equal(inHours(slots, "g2", atBangkok("2026-11-13", 10 * 60)), false);
});

test("prices: trial once, standard below Gold, own from Gold, the admin's special above all, plus the gym's entry", () => {
  const q = quote(cfg, "silver", { rate: 200000, trial: 0 }, null, 10, true, 5000);
  assert.deepEqual(q, { kind: "pack", sessions: 10, price: 855000, venue: 50000, travel: 0, total: 905000, perSession: 85500, source: "standard" }, "Silver: ราคากลาง ฿900 less 5%, + ฿50 × 10 for the gym");
  assert.equal(quote(cfg, "silver", null, null, 10, true, 0, 20000).total, 855000 + 200000, "at the client's place: + travel ฿200 × 10");
  assert.equal(quote(cfg, "silver", null, null, 1, false, 0).price, 45000, "first session: the trial price");
  assert.equal(quote(cfg, "silver", null, null, 1, true, 0).price, 90000, "trial used: one session at the rate");
  assert.equal(quote(cfg, "gold", { rate: 200000, trial: 30000 }, null, 1, false, 0).price, 30000, "Gold sets their own trial price");
  assert.match(checkOwnPrice(cfg, 200000, 0)!, /ไม่มีทดลองฟรี/, "no free trials");
  assert.equal(parsePricing({ session: { trialMin: 0, standard: { bronze: { rate: 70000, trial: 0 } } } }).session.trialMin, 10000, "the admin can't set free trials either");
  assert.equal(parsePricing({ session: { standard: { bronze: { rate: 70000, trial: 0 } } } }).session.standard.bronze.trial, 30000);
  assert.equal(quote(cfg, "bronze", null, { rate: 100000, trial: 50000 }, 20, true, 0).price, 1800000, "admin special price, 10% off 20");
  assert.match(checkOwnPrice(cfg, 20000, 10000)!, /฿300–฿5000/);
  assert.match(checkOwnPrice(cfg, 100000, 120000)!, /ทดลอง/);
  assert.equal(checkOwnPrice(parsePricing({ session: { trialMin: 10000 } }), 100000, 0)?.includes("฿100"), true);
  assert.equal(packExpiry(cfg, { kind: "pack", sessions: 10 }, "2026-11-13"), "2026-12-27", "45 days counting the day paid");
});

test("booking rules", () => {
  const k = { sessions: 10, refunded_sessions: 0, status: "paid", expires_on: "2026-12-01" };
  const t = atBangkok("2026-11-14", 8 * 60);
  assert.equal(bookingError(k, 3, t, NOW, true), null);
  assert.match(bookingError({ ...k, status: "pending" }, 0, t, NOW, true)!, /ยังไม่ได้ชำระ/);
  assert.match(bookingError(k, 10, t, NOW, true)!, /ครบ/);
  assert.match(bookingError({ ...k, refunded_sessions: 7 }, 3, t, NOW, true)!, /ครบ/, "refunded sessions can't be booked");
  assert.match(bookingError(k, 0, NOW + 30 * 60_000, NOW, true)!, /60 นาที/);
  assert.match(bookingError(k, 0, atBangkok("2026-12-02", 600), NOW, true)!, /หมดอายุ/);
  assert.match(bookingError(k, 0, atBangkok("2026-12-20", 600), NOW, true)!, /21 วัน/);
  assert.match(bookingError(k, 0, t, NOW, false)!, /นอกเวลาสอน/);
  assert.equal(sessionsLeft(k, 4), 6);
});

test("cancel, check-in, absences and disputes", () => {
  const start = atBangkok("2026-11-14", 8 * 60); // 22 h away
  assert.deepEqual(cancelOutcome("client", start, NOW), { status: "canceled", late: false });
  assert.deepEqual(cancelOutcome("client", start, start - 11 * 3600_000), { status: "late_cancel", late: true }, "under 12 h the client's session counts");
  assert.deepEqual(cancelOutcome("trainer", start, start - 3600_000), { status: "canceled", late: true }, "the trainer always gives it back (late is noted)");
  assert.equal(canCheckIn(start, start - 31 * 60_000), false);
  assert.equal(canCheckIn(start, start - 30 * 60_000), true);
  assert.equal(canCheckIn(start, start + 61 * 60_000), false);
  assert.equal(canReportAbsent(start, start + 19 * 60_000), false);
  assert.equal(canReportAbsent(start, start + 20 * 60_000), true);
  assert.equal(canDispute(new Date(NOW).toISOString(), NOW + 23 * 3600_000), true);
  assert.equal(canDispute(new Date(NOW).toISOString(), NOW + 25 * 3600_000), false);
  assert.equal(canDispute(null, NOW), false);
});

test("money: the trainer's and the gym's parts after a refund of unused sessions", () => {
  const k = { price_satang: 855000, venue_fee_satang: 5000, sessions: 10, refunded_sessions: 0 };
  assert.deepEqual(packParts(k), { trainer: 855000, venue: 50000, travel: 0 });
  assert.equal(refundAmount(k, 4), 342000 + 20000);
  assert.deepEqual(packParts({ ...k, refunded_sessions: 4 }), { trainer: 513000, venue: 30000, travel: 0 });
  assert.equal(packParts({ ...k, refunded_sessions: 4 }).trainer + refundAmount(k, 4) - 20000, 855000, "nothing lost to rounding");
  const m = { price_satang: 855000, venue_fee_satang: 0, travel_fee_satang: 20000, sessions: 10, refunded_sessions: 4 };
  assert.deepEqual(packParts(m), { trainer: 513000, venue: 0, travel: 120000 }, "travel for the 6 sessions left stays with the trainer");
  assert.equal(refundAmount(m, 4), 342000 + 80000);
});

test("training at the client's place: within the trainer's radius", async () => {
  const { withinRadius } = await import("./onsite");
  const { metres } = await import("./geo");
  const base = { lat: 13.78, lng: 100.54 };
  const condo = { lat: 13.78 + 0.036, lng: 100.54 }; // ~4 km north
  assert.equal(withinRadius(metres(base, condo), { radiusKm: 5 }), true);
  assert.equal(withinRadius(metres(base, condo), { radiusKm: 3 }), false);
});
