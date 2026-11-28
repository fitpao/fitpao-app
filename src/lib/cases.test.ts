// Case files: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCase, checkNote, outcomeSuspends, signalLines } from "./cases";

test("a case needs a category and a real summary; notes have a kind", () => {
  assert.equal(checkCase({ category: "off_app", summary: "ลูกค้า 2 คนแจ้งว่าชวนโอนตรง" }), null);
  assert.ok(checkCase({ category: "spam", summary: "ลูกค้า 2 คนแจ้งว่าชวนโอนตรง" }));
  assert.ok(checkCase({ category: "other", summary: " ok " }));
  assert.equal(checkNote({ kind: "evidence", body: "แคปแชท" }), null);
  assert.ok(checkNote({ kind: "delete", body: "แคปแชท" }));
  assert.ok(checkNote({ kind: "note", body: "x".repeat(2001) }));
});

test("outcomes and what the system already knows", () => {
  assert.deepEqual(["no_action", "warning", "suspended", "banned", "reinstated"].map((o) => outcomeSuspends(o as never)), [false, false, true, true, false]);
  const lines = signalLines({ noShows: 3, lateCancels: 0, disputes: 1, refundedSessions: 0, lowReviews: 1, hiddenReviews: 0, avgStars: 2.6, reviews: 5 }, 90);
  assert.deepEqual(lines.filter((l) => l.bad).map((l) => l.label), ["ไม่มาตามนัด (90 วัน)", "ข้อโต้แย้งที่ยังไม่ตัดสิน", "คะแนนเฉลี่ย"]);
});
