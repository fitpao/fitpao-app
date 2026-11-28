// Pictures and words trainers and gyms change themselves (README 6.43). npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { changed, coachBasicsIssue, contactIn, gymBasicsIssue, ownStaged, splitList } from "./self-edit";

test("contact details are found", () => {
  for (const t of ["โทร 081-234-5678", "0812345678", "+66 81 234 5678", "แอดไลน์ coachton", "LINE: ton.fit", "ทักมาที่ coach@gmail.com", "ig @coach.ton", "https://line.me/ti/p/x", "www.coachton.com"])
    assert.ok(contactIn(t), t);
});
test("ordinary words pass", () => {
  for (const t of ["เทรนออนไลน์และที่ยิม", "Deadline Fitness", "ลดไขมัน 10 กก. ใน 6 เดือน", "ISSA CPT 2019", "online coaching", "เปิด 06:00–22:00"])
    assert.ok(!contactIn(t), t);
});
test("a trainer's words: limits and no contacts", () => {
  const ok = { headline: "โค้ชลดไขมัน", about: "เทรนทั้งออนไลน์และที่ยิม", years: 9, specialties: ["ลดไขมัน"] };
  assert.equal(coachBasicsIssue(ok), null);
  assert.match(coachBasicsIssue({ ...ok, headline: "ทักไลน์ coachton" })!, /ไลน์/);
  assert.match(coachBasicsIssue({ ...ok, years: 61 })!, /0–60/);
  assert.match(coachBasicsIssue({ ...ok, specialties: Array(9).fill("x") })!, /8 อย่าง/);
});
test("a gym's words", () => {
  assert.equal(gymBasicsIssue({ open_hours: "ทุกวัน 06:00–22:00", amenities: ["ฟรีเวท"], about: "ใกล้ BTS" }), null);
  assert.match(gymBasicsIssue({ open_hours: "", amenities: [], about: "โทร 0812345678" })!, /เบอร์โทร/);
});
test("lists, changes, own staged files", () => {
  assert.deepEqual(splitList("ฟรีเวท, ห้องอาบน้ำ\nฟรีเวท,"), ["ฟรีเวท", "ห้องอาบน้ำ"]);
  assert.deepEqual(changed({ a: 1, b: ["x"], c: null }, { a: 1, b: ["y"], c: "" }), ["b", "c"]);
  const me = "11111111-1111-4111-8111-111111111111";
  assert.ok(ownStaged(me, `${me}/1700000-ab12.jpg`));
  assert.ok(!ownStaged(me, `22222222-2222-4222-8222-222222222222/x.jpg`));
  assert.ok(!ownStaged(me, `${me}/../x.jpg`));
});
