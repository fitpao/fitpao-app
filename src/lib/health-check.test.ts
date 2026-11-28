// PAR-Q+ kept once, checked before each session: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { healthChanges, healthState, healthSummary, HEALTH_VALID_DAYS, type HealthRow } from "./health-check";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-14T05:00:00Z");
const row = (o: Partial<HealthRow> = {}): HealthRow => ({
  parq: [false, false, false, false, false, false, false], condition_tags: [], conditions: null, medications: null, surgeries: "ไม่เคยผ่าตัด", pregnant: false,
  injuries: [], health_done_at: new Date(NOW - 30 * DAY).toISOString(), screening_level: "clear", status: "draft", ...o,
});

test("answered once: good for training (an onsite client needs no online plan)", () => {
  const st = healthState(row(), NOW);
  assert.equal(st.done, true);
  assert.equal(st.canTrain, true);
  assert.equal(st.ageDays, 30);
  assert.equal(healthState(null, NOW).canTrain, false, "never answered");
  assert.match(healthState(null, NOW).blocker!, /ยังไม่ได้ทำ/);
});

test("a confirmation resets the 12 months; after 12 months the client reviews it", () => {
  const old = row({ health_done_at: new Date(NOW - 400 * DAY).toISOString() });
  assert.equal(healthState(old, NOW).expired, true, `PAR-Q+ is valid ${HEALTH_VALID_DAYS} days`);
  assert.match(healthState(old, NOW).blocker!, /12 เดือน/);
  const confirmed = { ...old, health_confirmed_at: new Date(NOW - 10 * DAY).toISOString() };
  assert.equal(healthState(confirmed, NOW).expired, false);
  assert.equal(healthState(confirmed, NOW).checkedAt, confirmed.health_confirmed_at);
});

test("a coach's open request, or a doctor's note still needed, holds the session", () => {
  assert.equal(healthState(row({ health_ask_at: new Date(NOW).toISOString() }), NOW).canTrain, false);
  const q1 = row({ parq: [true, false, false, false, false, false, false], screening_level: "clearance" });
  assert.equal(healthState(q1, NOW).clearance, true);
  assert.equal(healthState({ ...q1, clearance_received_at: new Date(NOW).toISOString() }, NOW).canTrain, true, "doctor's note received");
  assert.equal(healthState({ ...q1, status: "approved" }, NOW).canTrain, true, "the coach approved the plan after the note");
});

test("the trainer sees what is on file, in short lines", () => {
  const s = healthSummary(row({ parq: [false, false, false, false, true, true, false], condition_tags: ["เบาหวาน"], medications: "Metformin (ลูกค้าบันทึกเอง)", injuries: [{ area: "lowback", note: "ตึงเวลานั่งนาน" }] }));
  assert.deepEqual(s.parq, ["ข้อ 5 ทานยาโรคเรื้อรัง", "ข้อ 6 กระดูก ข้อ กล้ามเนื้อ"]);
  assert.equal(s.conditions, "เบาหวาน");
  assert.deepEqual(s.injuries, ["หลังส่วนล่าง (ตึงเวลานั่งนาน)"]);
  assert.equal(s.surgeries, "", "\"never\" isn't worth a line");
});

test("an update lists exactly what changed", () => {
  const before = row({ injuries: [{ area: "lowback", note: "" }] });
  const after = row({ parq: [false, false, false, false, false, true, false], injuries: [{ area: "lowback", note: "" }, { area: "knee", note: "ปวดตอนขึ้นบันได" }], medications: "ยาแก้อักเสบ 5 วัน", pregnant: true });
  const ch = healthChanges(before, after);
  assert.ok(ch.includes("PAR-Q ข้อ 6 กระดูก ข้อ กล้ามเนื้อ: ไม่ใช่ → ใช่"), ch.join("|"));
  assert.ok(ch.includes("อาการบาดเจ็บใหม่: เข่า (ปวดตอนขึ้นบันได)"));
  assert.ok(ch.includes("ยาที่ทาน: ยาแก้อักเสบ 5 วัน"));
  assert.ok(ch.some((c) => c.includes("ตั้งครรภ์")));
  assert.deepEqual(healthChanges(before, before), [], "saving the same answers changes nothing");
  assert.deepEqual(healthChanges(null, after), [], "the first answers aren't a change");
});
