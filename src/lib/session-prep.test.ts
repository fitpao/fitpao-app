import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPrep, DEFAULT_PREP, prepFor, prepLines, prepProgress, prepReminder, toggleDone } from "./session-prep";

test("prep: clean trims, squashes spaces, drops blanks and repeats, caps length and count", () => {
  assert.deepEqual(cleanPrep(["  ขวดน้ำ ", "", "ขวดน้ำ", "ผ้า   เช็ดตัว", 5, null], 10), ["ขวดน้ำ", "ผ้า เช็ดตัว"]);
  assert.equal(cleanPrep(["ก".repeat(80)], 10)[0].length, 60);
  assert.equal(cleanPrep(["a", "b", "c", "d"], 2).length, 2);
  assert.deepEqual(prepLines("ชุดว่ายน้ำ\r\n\nแว่นตา\n", 6), ["ชุดว่ายน้ำ", "แว่นตา"]);
  assert.deepEqual(cleanPrep(["a\u0007b"], 5), ["a b"]);
});

test("prep: app list until the trainer sets one; this session's asks come last, marked", () => {
  const app = prepFor(null, null);
  assert.deepEqual(app.map((i) => i.label), [...DEFAULT_PREP]);
  assert.ok(app.every((i) => !i.fromTrainer));
  const own = prepFor(["ชุดออกกำลังกาย", "ขวดน้ำ"], ["งดกาแฟก่อนวัดผล", "ขวดน้ำ"]);
  assert.deepEqual(own.map((i) => i.label), ["ชุดออกกำลังกาย", "ขวดน้ำ", "งดกาแฟก่อนวัดผล"]);
  assert.ok(own.every((i) => i.fromTrainer));
  const extraOnly = prepFor([], ["ชุดว่ายน้ำ"]);
  assert.equal(extraOnly.length, DEFAULT_PREP.length + 1);
  assert.equal(extraOnly.at(-1)!.fromTrainer, true);
  assert.equal(extraOnly.at(-1)!.extra, true);
  assert.ok(own.slice(0, 2).every((i) => !i.extra));
});

test("prep: progress counts only ticks still on the list", () => {
  const items = prepFor(["a", "b", "c"], null);
  assert.deepEqual(prepProgress(items, ["a", "x"]), { ready: 1, total: 3, all: false });
  assert.deepEqual(prepProgress(items, ["A", "b", "c"]), { ready: 3, total: 3, all: true });
  assert.deepEqual(prepProgress(items, null), { ready: 0, total: 3, all: false });
});

test("prep: toggle keeps only real items, refuses unknown ones", () => {
  const items = prepFor(["a", "b"], null);
  assert.deepEqual(toggleDone(items, ["gone"], "a", true), ["a"]);
  assert.deepEqual(toggleDone(items, ["a", "b"], "a", false), ["b"]);
  assert.deepEqual(toggleDone(items, ["a"], "a", true), ["a"]);
  assert.equal(toggleDone(items, [], "not on list", true), null);
});

test("prep: reminder names the trainer's asks", () => {
  assert.equal(prepReminder(["งดกาแฟก่อนวัดผล", "เสื่อโยคะ"]), "เทรนเนอร์ฝากเตรียม: งดกาแฟก่อนวัดผล, เสื่อโยคะ");
  assert.equal(prepReminder([]), "เตรียมชุด รองเท้า น้ำ");
});
