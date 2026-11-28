// สรุปหลังเทรน (README 6.45): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { logText, parseLine, parseLog, recapOf } from "./session-log";

test("one line per exercise", () => {
  assert.deepEqual(parseLine("Back Squat 60x10, 70x8, 80 x 6"), { name: "Back Squat", sets: [{ kg: 60, reps: 10 }, { kg: 70, reps: 8 }, { kg: 80, reps: 6 }] });
  assert.deepEqual(parseLine("Push-up x15, x12"), { name: "Push-up", sets: [{ kg: null, reps: 15 }, { kg: null, reps: 12 }] }, "body weight");
  assert.deepEqual(parseLine("Leg Press 3x12@120"), { name: "Leg Press", sets: [1, 2, 3].map(() => ({ kg: 120, reps: 12 })) }, "sets × reps @ kg");
  assert.deepEqual(parseLine("ดึงข้อ: 5×8"), { name: "ดึงข้อ", sets: [{ kg: 5, reps: 8 }] }, "Thai names, ×, a colon");
  assert.equal(parseLine("Back Squat"), null);
  assert.equal(parseLine("Bench Press 60xx10"), null);
});

test("the whole box", () => {
  const r = parseLog("Back Squat 60x10, 70x8\n\nBench Press 50x10");
  assert.equal(r.error, undefined);
  assert.equal(r.log.length, 2);
  assert.match(parseLog("Back Squat 60x10\nวันนี้ดีมาก").error ?? "", /อ่านบรรทัดนี้ไม่ออก/);
  assert.equal(logText(r.log), "Back Squat 60x10, 70x8\nBench Press 50x10");
  assert.deepEqual(parseLog(logText(r.log)).log, r.log, "edits round-trip");
});

test("recap: weight moved and new bests", () => {
  const today = parseLog("Back Squat 60x10, 85x5\nPush-up x15").log;
  const before = [parseLog("back squat 80x5").log, parseLog("Bench Press 50x10").log];
  const r = recapOf(today, before);
  assert.deepEqual([r.exercises, r.sets, r.volume], [2, 3, 60 * 10 + 85 * 5]);
  assert.deepEqual(r.bests, [{ name: "Back Squat", kg: 85, before: 80 }]);
  assert.deepEqual(recapOf(today, []).bests, [], "the first time is not a 'new best'");
});
