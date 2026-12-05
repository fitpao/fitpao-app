// สมาชิกของฉัน (README 6.71): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { expiryAfterMonths, packState, renewalStart } from "./own-packs";

const base = { id: "k", status: "active" as const, sessions: 10, used: 3, starts_on: "2026-12-01", expires_on: "2027-02-28" };
test("what's left and when to remind", () => {
  assert.deepEqual(packState(base, "2026-12-05"), { left: 7, daysLeft: 85, expired: false, done: false, live: true, renewSoon: false, label: "ใช้งานอยู่" });
  assert.equal(packState({ ...base, used: 8 }, "2026-12-05").renewSoon, true, "2 sessions left");
  assert.equal(packState(base, "2027-02-22").label, "ใกล้หมด", "6 days left");
  assert.equal(packState(base, "2027-03-01").label, "หมดอายุ");
  assert.equal(packState({ ...base, used: 10, status: "finished" }, "2026-12-05").label, "ใช้ครบแล้ว");
  assert.equal(packState({ ...base, starts_on: "2026-12-10" }, "2026-12-05").live, false);
  const monthly = packState({ ...base, sessions: null, used: 40 }, "2026-12-05");
  assert.equal(monthly.left, null);
  assert.equal(monthly.live, true, "time-based: no session count");
});

test("months and renewals", () => {
  assert.equal(expiryAfterMonths("2026-12-05", 1), "2027-01-04");
  assert.equal(expiryAfterMonths("2027-01-31", 1), "2027-02-27", "end of a short month");
  assert.equal(expiryAfterMonths("2026-12-01", 3), "2027-02-28");
  assert.equal(renewalStart({ expires_on: "2026-12-31" }, "2026-12-20"), "2027-01-01");
  assert.equal(renewalStart({ expires_on: "2026-12-01" }, "2026-12-20"), "2026-12-20");
  assert.equal(renewalStart({ expires_on: null }, "2026-12-20"), "2026-12-20");
});
