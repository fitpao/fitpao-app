// Packs at the gym: more time when ill, money back for a change of mind, the biggest pack by rank (README 6.35): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTEND_LATE_DAYS, extendAskError, extendedUntil, extendError, refundError, refundUntil } from "./pack-requests";
import { defaultPricing, packHold, parsePricing, planAllowed } from "./pricing";

const cfg = defaultPricing();
const C = "11111111-1111-4111-8111-111111111111";
const paid = "2026-11-13T03:00:00.000Z"; // 10:00 Bangkok
const pack = { kind: "pack", sessions: 10, refunded_sessions: 0, status: "paid", paid_at: paid, expires_on: "2026-12-27" };

test("a trainer is paid the whole pack, so the biggest pack depends on the rank", () => {
  assert.deepEqual(cfg.session.maxPack, { bronze: 10, silver: 20, gold: 30, platinum: 50 });
  assert.equal(planAllowed(cfg, "bronze", { kind: "pack", sessions: 10 }), true);
  assert.equal(planAllowed(cfg, "bronze", { kind: "pack", sessions: 20 }), false, "Bronze: up to 10 sessions");
  assert.equal(planAllowed(cfg, "bronze", { kind: "monthly", months: 1 }), true);
  assert.equal(planAllowed(cfg, "bronze", { kind: "monthly", months: 3 }), false, "…and one month");
  assert.equal(planAllowed(cfg, "silver", { kind: "monthly", months: 6 }), false, "Silver: up to 3 months");
  assert.equal(planAllowed(cfg, "gold", { kind: "monthly", months: 6 }), true);
  assert.equal(planAllowed(cfg, "platinum", { kind: "monthly", months: 12 }), true);
  const c = parsePricing({ session: { maxPack: { bronze: 1, silver: 15, gold: 101 } }, monthly: { maxMonths: { gold: 13 } } });
  assert.equal(c.session.maxPack.gold, 30, "over 100 is refused");
  assert.equal(c.session.maxPack.bronze, 1, "the admin may allow trials only");
  assert.equal(c.session.maxPack.silver, 15, "any whole number of sessions up to 100 (README 6.36)");
  assert.equal(c.monthly.maxMonths.gold, 6, "at most 12 months");
});

test("the money waits at least the days a client may change their mind", () => {
  assert.equal(cfg.session.coolingOffDays, 7);
  assert.equal(packHold(cfg, 1), 7, "Platinum's 1 day becomes 7");
  assert.equal(packHold(cfg, 10), 10, "a longer hold stays");
  assert.equal(packHold(parsePricing({ session: { coolingOffDays: 0 } }), 1), 1, "switched off: the rank's hold");
  assert.equal(parsePricing({ session: { coolingOffDays: 31 } }).session.coolingOffDays, 7, "0–30 days");
});

test("changed mind: all back within the days after paying, if nothing was used", () => {
  const now = Date.parse(paid) + 3 * 86_400_000;
  assert.equal(refundUntil(paid, 7), "2026-11-20T03:00:00.000Z");
  assert.equal(refundError(pack, 0, now, 7), null);
  assert.match(refundError(pack, 1, now, 7)!, /เทรนไปแล้ว/, "a session done (or counted) closes it");
  assert.match(refundError(pack, 0, Date.parse(paid) + 8 * 86_400_000, 7)!, /เลย 7 วัน.*ขยายเวลา/, "too late: ask for more time instead");
  assert.match(refundError(pack, 0, now, 0)!, /ไม่มีการคืน/, "the admin switched it off");
  assert.match(refundError({ ...pack, refunded_sessions: 2 }, 0, now, 7)!, /ไม่ได้/, "already partly refunded");
  assert.equal(refundError({ ...pack, kind: "monthly", sessions: 3 }, 0, now, 7), null, "a monthly plan too");
});

test("ill or injured: more time on a pack with something left, while it runs or soon after it ends", () => {
  assert.equal(extendError(pack, 4, "2026-12-01"), null);
  assert.match(extendError(pack, 0, "2026-12-01")!, /ใช้ครบ/);
  assert.equal(extendError({ ...pack, kind: "monthly", sessions: 3 }, 0, "2026-12-01"), null, "a monthly plan has no count");
  assert.equal(extendError(pack, 4, "2027-01-20"), null, `ended, asked within ${EXTEND_LATE_DAYS} days`);
  assert.match(extendError(pack, 4, "2027-02-01")!, /หมดอายุเกิน/);
  assert.match(extendError({ ...pack, refunded_sessions: 10 }, 0, "2026-12-01")!, /คืนเงินแล้ว/);
  const ask = { reason: "sick", days: 14, note: "เป็นไข้หวัดใหญ่ หมอให้พัก", files: [{ name: "ใบแพทย์", path: `${C}/1-a.jpg` }] };
  assert.equal(extendAskError(ask, C), null);
  assert.match(extendAskError({ ...ask, reason: "bored" }, C)!, /เหตุผล/);
  assert.match(extendAskError({ ...ask, days: 91 }, C)!, /1–90/);
  assert.match(extendAskError({ ...ask, note: "ป่วย" }, C)!, /อย่างน้อย 5/);
  assert.match(extendAskError({ ...ask, files: [{ name: "x", path: "someone-else/1.jpg" }] }, C)!, /ไฟล์ไม่ถูกต้อง/, "only files in the client's own folder");
  assert.match(extendAskError({ ...ask, files: [1, 2, 3, 4].map((i) => ({ name: "x", path: `${C}/${i}.jpg` })) }, C)!, /ไม่เกิน 3/);
  assert.equal(extendAskError({ ...ask, files: [] }, C), null, "a doctor's note helps but isn't required");
  assert.equal(extendedUntil("2026-12-27", "2026-12-01", 14), "2027-01-10", "added to the end date");
  assert.equal(extendedUntil("2026-12-27", "2027-01-05", 14), "2027-01-19", "ended already: from today");
});

test("the admin's packs by the session: add, edit, remove; bigger ones up to 100 sessions (README 6.36)", async () => {
  const { packPrice, packSizes, packValidDays, parsePacks, PACK_MAX_SESSIONS } = await import("./pricing");
  assert.deepEqual(packSizes(cfg), [1, 10, 20, 30, 40, 50], "1 (trial), 10, 20, 30, 40, 50 to start with");
  assert.deepEqual(cfg.session.packs.map((p) => p.days), [14, 45, 90, 120, 150, 180]);
  assert.equal(packPrice(100000, 50000, 30, cfg), 2640000, "฿1,000 × 30 less 12%");
  assert.equal(packPrice(100000, 50000, 1, cfg), 50000, "one session: the trial price");
  assert.equal(packPrice(100000, 50000, 25, cfg), 2500000, "a size not on sale gets no % off");
  const ps = parsePacks([{ sessions: 60, off: 20, days: 240 }, { sessions: 10, off: 5, days: 45 }, { sessions: 10, off: 9, days: 9 }, { sessions: 101, off: 0, days: 30 }, { sessions: 30, off: 2, days: 100 }]);
  assert.deepEqual(ps.map((p) => p.sessions), [1, 10, 30, 60], "sorted, one per size, at most 100, the trial added back");
  assert.equal(ps[2].off, 5, "a bigger pack never gets less off than a smaller one");
  assert.equal(PACK_MAX_SESSIONS, 100);
  assert.equal(parsePacks(Array.from({ length: 12 }, (_, i) => ({ sessions: i + 1, off: 0, days: 30 }))).length, 8, "eight sizes at most");
  assert.equal(packValidDays(cfg, 25), 90, "an old offer of a size since removed: the days of the next smaller pack");
  assert.equal(planAllowed(cfg, "gold", { kind: "pack", sessions: 30 }), true, "Gold up to 30");
  assert.equal(planAllowed(cfg, "gold", { kind: "pack", sessions: 40 }), false);
  assert.equal(planAllowed(cfg, "platinum", { kind: "pack", sessions: 50 }), true, "Platinum up to 50");
});
