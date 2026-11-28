// ฝึกสัปดาห์นี้ (README 6.42): the week's training days done and the one-line note. npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { weekStates, weekTrainSummary, type DayState } from "./week";

const days = (...s: DayState[]) => s.map((state, i) => ({ date: `2026-11-${String(16 + i).padStart(2, "0")}`, state }));

test("weekStates: done / missed / today / upcoming / rest / none", () => {
  const week = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"];
  const w = (d: string, rest: boolean, done: boolean) => ({ scheduled_date: d, is_rest_day: rest, done });
  const s = weekStates(week, "2026-11-18", [w("2026-11-16", false, true), w("2026-11-17", false, false), w("2026-11-18", false, false), w("2026-11-19", true, false), w("2026-11-20", false, false)]);
  assert.deepEqual(s.map((d) => d.state), ["done", "missed", "today", "rest", "upcoming", "none", "none"]);
});

test("summary: counts done of the training days; rest and empty days don't count", () => {
  const x = weekTrainSummary(days("done", "rest", "done", "today", "upcoming", "rest", "none"));
  assert.equal(x.done, 2); assert.equal(x.total, 4); assert.equal(x.left, 2); assert.equal(x.missed, 0);
  assert.equal(x.note, "วันนี้ถึงคิวฝึก · เหลืออีก 2 วัน");
});

test("summary: a missed day is not 'left'; nothing ahead → next week", () => {
  const a = weekTrainSummary(days("done", "missed", "rest", "upcoming"));
  assert.equal(a.left, 1); assert.equal(a.missed, 1); assert.equal(a.note, "เหลืออีก 1 วัน");
  const b = weekTrainSummary(days("done", "missed", "rest", "rest", "done"));
  assert.equal(b.left, 0); assert.equal(b.note, "ไว้ลุยต่อสัปดาห์หน้า");
});

test("summary: all done → praise; today is the last one → says so; nothing planned → empty", () => {
  assert.equal(weekTrainSummary(days("done", "rest", "done")).note, "ครบทุกวันแล้ว เก่งมาก");
  assert.equal(weekTrainSummary(days("done", "today", "rest")).note, "วันนี้ถึงคิวฝึก · วันสุดท้ายของสัปดาห์");
  const none = weekTrainSummary(days("none", "none", "rest"));
  assert.equal(none.total, 0); assert.equal(none.note, "");
});
