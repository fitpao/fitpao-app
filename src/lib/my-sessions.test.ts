// นัดเทรนที่ยิมของลูกค้า (README 6.44): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bkkDate, countdown, gymStats, gymWeek, mapsUrl, mondayOf, sessionIcs } from "./my-sessions";

// 18:00 in Bangkok = 11:00 UTC
const S = (date: string, status: string, checked = false) => ({ starts_at: `${date}T11:00:00.000Z`, status, checked_in_at: checked ? `${date}T11:01:00.000Z` : null });
const today = "2026-11-21"; // Saturday

test("dates in Bangkok and the week's Monday", () => {
  assert.equal(bkkDate("2026-11-20T18:30:00.000Z"), "2026-11-21", "01:30 the next day in Bangkok");
  assert.equal(mondayOf(today), "2026-11-16");
  assert.equal(mondayOf("2026-11-22"), "2026-11-16", "Sunday belongs to the week before");
});

test("countdown words", () => {
  assert.deepEqual([countdown(0), countdown(45), countdown(120), countdown(135), countdown(3 * 1440 + 5)], ["ถึงเวลาแล้ว", "อีก 45 นาที", "อีก 2 ชม.", "อีก 2 ชม. 15 นาที", "อีก 3 วัน"]);
});

test("this week: trained, booked, missed, free", () => {
  const wk = gymWeek([S("2026-11-16", "done"), S("2026-11-18", "booked"), S("2026-11-19", "no_show_client"), S("2026-11-21", "booked", true), S("2026-11-22", "booked"), S("2026-11-20", "canceled")], today);
  assert.equal(wk.length, 7);
  assert.deepEqual(wk.map((d) => d.state), ["done", "free", "missed", "missed", "free", "done", "booked"]);
});

test("totals, the streak and badges", () => {
  const s = gymStats([S("2026-10-28", "done"), S("2026-11-03", "done"), S("2026-11-04", "done"), S("2026-11-10", "done"), S("2026-11-17", "done"), S("2026-11-20", "late_cancel")], today);
  assert.deepEqual([s.total, s.month, s.streak], [5, 4, 4]);
  assert.equal(s.badge, "เริ่มติดแล้ว");
  assert.deepEqual(s.next, { at: 10, name: "ขาประจำ", left: 5 });
  assert.equal(gymStats([S("2026-11-10", "done"), S("2026-11-03", "done")], today).streak, 2, "this week not over: still on");
  assert.equal(gymStats([S("2026-11-03", "done")], today).streak, 0, "a week skipped ends it");
  assert.equal(gymStats([], today).next?.at, 1);
});

test("calendar file and map link", () => {
  const ics = sessionIcs("s1", "2026-11-21T11:00:00.000Z", "โค้ชต้น", "ฟิตฮับ, อารีย์");
  assert.match(ics, /DTSTART:20261121T110000Z\r\nDTEND:20261121T120000Z/);
  assert.match(ics, /TRIGGER:-PT2H/);
  assert.match(ics, /LOCATION:ฟิตฮับ\\, อารีย์/);
  assert.equal(mapsUrl({ name: "ฟิตฮับ", maps_url: "https://maps.app.goo.gl/x" }), "https://maps.app.goo.gl/x");
  assert.ok(mapsUrl({ name: "ฟิตฮับ", area: "อารีย์", maps_url: "javascript:alert(1)" }).startsWith("https://www.google.com/maps/search/"), "only an https link of the gym's own");
});
