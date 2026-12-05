// Trainer Membership V2 (README 6.68): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { annualDeal, downgradePreview, feeOf, keeps, launchPrice, quotaState, seatError, type PlanVersion, type Usage } from "./trainer-v2";

test("Hybrid commission on 10,000 baht (the plan's worked example)", () => {
  const base = 1_000_000;
  assert.equal(keeps(base, 0), 1_000_000, "BYO: 0 GP");
  assert.equal(feeOf(base, 1000), 100_000, "marketplace first: 1,000 baht");
  assert.equal(keeps(base, 500), 950_000, "repeat: keeps 9,500 baht");
  assert.equal(feeOf(1, 500), 0, "rounds like the database: half up");
  assert.equal(feeOf(10, 500), 1);
  assert.equal(feeOf(9, 500), 0);
});

test("a year is 10 months", () => {
  assert.deepEqual(annualDeal({ monthly_satang: 19900, annual_satang: 199000 }), { saving: 39800, perMonth: 16583 });
  assert.equal(annualDeal({ monthly_satang: 39900, annual_satang: 399000 }).perMonth, 33250);
});

test("quotas: full, near, unlimited", () => {
  assert.deepEqual(quotaState(5, 5), { pct: 100, label: "5/5", full: true, near: false });
  assert.equal(quotaState(16, 20).near, true);
  assert.deepEqual(quotaState(130, null), { pct: 0, label: "130", full: false, near: false });
});

test("downgrade preview counts reservations as taken", () => {
  const u: Usage = { plan: "pro", plan_version: 1, plan_status: "draft", roster: { used: 34, limit: null }, connected: { used: 18, reserved: 2, limit: 50 }, marketplace: 6, storage_mb: 15360 };
  assert.deepEqual(downgradePreview(u, { roster_limit: 20, connected_limit: 5 }), { rosterOver: 14, connectedOver: 15 });
  assert.deepEqual(downgradePreview(u, { roster_limit: null, connected_limit: 20 }), { rosterOver: 0, connectedOver: 0 });
});

test("the database's seat errors in Thai", () => {
  assert.match(seatError("quota_full:connected:5")!, /เชื่อมแอปเต็มแล้ว \(5 คน/);
  assert.match(seatError("ERROR: quota_full:roster:20")!, /รายชื่อลูกค้าเต็มแล้ว/);
  assert.equal(seatError("something else"), null);
});

test("launch price (ผู้ก่อตั้ง): yearly, while places and the date last", () => {
  const coach: PlanVersion = { id: "c", plan_key: "coach", version: 1, monthly_satang: 19900, annual_satang: 199000, roster_limit: null, connected_limit: 20, storage_mb: 5120, status: "approved", launch_annual_satang: 99000, launch_limit: 300, launch_used: 12 };
  assert.equal(launchPrice(coach, "year", "2026-12-05"), 99000);
  assert.equal(launchPrice(coach, "month", "2026-12-05"), null, "no monthly launch price set");
  assert.equal(launchPrice({ ...coach, launch_used: 300 }, "year", "2026-12-05"), null, "300 places used");
  assert.equal(launchPrice({ ...coach, launch_ends_on: "2026-12-31" }, "year", "2027-01-01"), null, "date passed");
});
