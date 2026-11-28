// แจ้งเตือนก่อนนัด (README 6.45): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { lineCodeIn, lineSignatureOk, newLineCode, prefsOrDefault, pushSubOk, soonText, soonWindow } from "./remind";

test("the 2-hour window and words", () => {
  const w = soonWindow(Date.parse("2026-11-21T09:00:00Z"));
  assert.deepEqual(w, { from: "2026-11-21T09:30:00.000Z", to: "2026-11-21T11:15:00.000Z" });
  assert.match(soonText(false, "โค้ชต้น", "วันนี้ 18:00", "ฟิตฮับ").title, /^อีก 2 ชม\. เทรนกับโค้ชต้น$/);
  assert.match(soonText(true, "สมชาย", "วันนี้ 18:00", "ฟิตฮับ").title, /สอนสมชาย/);
  assert.match(soonText(false, "โค้ชต้น", "วันนี้ 18:00", "ฟิตฮับ", "เทรนเนอร์ฝากเตรียม: เสื่อโยคะ").body, /เทรนเนอร์ฝากเตรียม: เสื่อโยคะ/);
  assert.match(soonText(false, "โค้ชต้น", "วันนี้ 18:00", "ฟิตฮับ").body, /เตรียมชุด รองเท้า น้ำ/);
});

test("settings: everything on until changed", () => {
  assert.deepEqual(prefsOrDefault(null), { day_before: true, two_hours: true, push: true, line: true });
  assert.equal(prefsOrDefault({ two_hours: false }).two_hours, false);
});

test("LINE: signature and link code", () => {
  const body = JSON.stringify({ events: [] });
  const sig = createHmac("sha256", "s3cret").update(body).digest("base64");
  assert.ok(lineSignatureOk(body, "s3cret", sig));
  assert.ok(!lineSignatureOk(body, "other", sig));
  assert.ok(!lineSignatureOk(body + " ", "s3cret", sig));
  assert.ok(!lineSignatureOk(body, "s3cret", null));
  assert.equal(lineCodeIn("รหัส 482 913 ครับ"), "482913");
  assert.equal(lineCodeIn("4829131"), null, "seven digits is not a code");
  assert.equal(lineCodeIn("สวัสดี"), null);
  const c = newLineCode(() => 0);
  assert.equal(c, "100000");
  assert.match(newLineCode(), /^[1-9]\d{5}$/);
});

test("a phone's push address is checked", () => {
  const ok = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123def456", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
  assert.ok(pushSubOk(ok));
  assert.ok(!pushSubOk({ ...ok, endpoint: "http://insecure.example/x" }));
  assert.ok(!pushSubOk({ ...ok, keys: { p256dh: "<script>", auth: "x" } }));
  assert.ok(!pushSubOk(null));
  // only the browsers' push services: never an address someone typed (the server posts to it)
  assert.ok(pushSubOk({ ...ok, endpoint: "https://web.push.apple.com/QGx1" }));
  assert.ok(pushSubOk({ ...ok, endpoint: "https://updates.push.services.mozilla.com/wpush/v2/gAAA" }));
  assert.ok(pushSubOk({ ...ok, endpoint: "https://wns2-sg2p.notify.windows.com/w/?token=AwYA" }));
  assert.ok(!pushSubOk({ ...ok, endpoint: "https://attacker.example/fcm.googleapis.com/x" }));
  assert.ok(!pushSubOk({ ...ok, endpoint: "https://fcm.googleapis.com.evil.example/x" }));
  assert.ok(!pushSubOk({ ...ok, endpoint: "https://fcm.googleapis.com:8443/x" }));
});
