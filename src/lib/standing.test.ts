// จองประจำทุกสัปดาห์ (README 6.45): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePicks, pickOf, pickText, planWeekly, weeklyOptions } from "./standing";

// Bangkok 18:00 = 11:00 UTC; 2026-11-23 is a Monday
const at = (date: string, hour = 18) => Date.parse(`${date}T${String(hour - 7).padStart(2, "0")}:00:00Z`);

test("a start as a weekly pick, and in words", () => {
  assert.deepEqual(pickOf(at("2026-11-23")), { dow: 1, time: "18:00" });
  assert.deepEqual(pickOf(at("2026-11-29", 9)), { dow: 7, time: "09:00" }, "Sunday is 7");
  assert.equal(pickText([{ dow: 4, time: "18:00" }, { dow: 1, time: "18:00" }, { dow: 6, time: "09:00" }]), "ส. 09:00 · จ. พฤ. 18:00");
});

test("options and the plan", () => {
  const starts = [at("2026-11-23"), at("2026-11-23", 19), at("2026-11-26"), at("2026-11-30"), at("2026-12-03"), at("2026-11-24")];
  assert.deepEqual(weeklyOptions(starts).map((p) => `${p.dow}-${p.time}`), ["1-18:00", "1-19:00", "2-18:00", "4-18:00"]);
  const plan = planWeekly(starts, [{ dow: 1, time: "18:00" }, { dow: 4, time: "18:00" }], 3);
  assert.deepEqual(plan, [at("2026-11-23"), at("2026-11-26"), at("2026-11-30")], "earliest first, up to what's left");
  assert.deepEqual(planWeekly(starts, [{ dow: 1, time: "18:00" }, { dow: 1, time: "19:00" }], 9, true), [at("2026-11-23"), at("2026-11-30")], "a monthly plan: one a day");
  assert.deepEqual(planWeekly(starts, [{ dow: 5, time: "18:00" }], 5), [], "a day the trainer isn't open: nothing");
});

test("picks from the form are checked", () => {
  assert.deepEqual(parsePicks(["1-18:00", "4-18:00"]), [{ dow: 1, time: "18:00" }, { dow: 4, time: "18:00" }]);
  assert.deepEqual(parsePicks(["1-18:00", "1-19:00"]), [{ dow: 1, time: "18:00" }], "one time per day");
  assert.equal(parsePicks(["8-18:00"]), null);
  assert.equal(parsePicks(["1-18:15"]), null);
  assert.equal(parsePicks([]), null);
  assert.equal(parsePicks(["1-08:00", "2-08:00", "3-08:00", "4-08:00", "5-08:00"]), null, "at most 4 a week");
});
