// ผู้วางแผนอาหาร (README 6.43): the wording both sides read. The rules themselves are tested in supabase/tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstName, readOnlyNote, type PlannerState } from "./meal-planner";

const s = (over: Partial<PlannerState> = {}): PlannerState => ({
  planner: { id: "t1", name: "โค้ชต้น ธนากร", side: "gym", chosen: true },
  pending: null,
  choices: [{ id: "t2", name: "โค้ชเมย์ พิมพ์ชนก", side: "online" }, { id: "t1", name: "โค้ชต้น ธนากร", side: "gym" }],
  ...over,
});

test("the online coach reads who the client picked", () => {
  const n = readOnlyNote(s(), "t2", "วิภาวี มั่นคง")!;
  assert.match(n, /^วิภาวีเลือกให้โค้ชต้น ธนากร \(เทรนที่ยิม\) วางแผน/);
  assert.match(n, /ดูได้อย่างเดียว/);
});
test("the planner, or a trainer the client doesn't train with, gets no note", () => {
  assert.equal(readOnlyNote(s(), "t1", "วิภาวี"), null);
  assert.equal(readOnlyNote(s(), "t9", "วิภาวี"), null);
  assert.equal(readOnlyNote(null, "t2", "วิภาวี"), null);
});
test("no pick: 'ตอนนี้…'", () => {
  assert.match(readOnlyNote(s({ planner: { id: "t2", name: "โค้ชเมย์", side: "online", chosen: false } }), "t1", "วิภาวี")!, /^ตอนนี้โค้ชเมย์ \(เทรนออนไลน์\)/);
});
test("first names", () => {
  assert.equal(firstName("โค้ชเมย์ พิมพ์ชนก"), "โค้ชเมย์");
  assert.equal(firstName("  สมชาย  "), "สมชาย");
});
