// Trainer profiles: application documents, the coach page, changes the admin approves. npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChanges, checkDoc, describeChanges, droppedCertFiles, hasChanges, mergeCerts, ownPath, pageFromApplication, parseCertFiles, profileChanges, publicCerts, splitList, type CoachPage } from "./coach";

const U = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-2222-3333-4444-555555555555";

test("files: pictures or PDF only, PDF up to 5 MB", () => {
  assert.equal(checkDoc({ type: "image/jpeg", size: 3_000_000, name: "a.jpg" }, "imageOrPdf"), null);
  assert.equal(checkDoc({ type: "application/pdf", size: 900_000, name: "c.pdf" }, "imageOrPdf"), null);
  assert.equal(checkDoc({ type: "application/pdf", size: 6 * 1024 * 1024, name: "big.pdf" }, "imageOrPdf"), "PDF ต้องไม่เกิน 5 MB");
  assert.equal(checkDoc({ type: "application/msword", size: 1000, name: "cv.doc" }, "imageOrPdf"), "รับเฉพาะรูปภาพหรือ PDF");
  assert.equal(checkDoc({ type: "application/pdf", size: 1000, name: "id.pdf" }, "image"), "ช่องนี้รับเฉพาะรูปภาพ", "the ID card takes pictures only");
  assert.notEqual(checkDoc({ type: "video/mp4", size: 1000, name: "v.mp4" }, "image"), null);
  assert.equal(checkDoc({ type: "", size: 1000, name: "photo.HEIC" }, "image"), null, "iPhone photos without a type still count as pictures");
});

test("files must be in the trainer's own folder", () => {
  assert.ok(ownPath(U, `${U}/1700-abc.jpg`));
  assert.ok(!ownPath(U, `${OTHER}/1700-abc.jpg`));
  assert.ok(!ownPath(U, `${U}/../${OTHER}/x.jpg`));
  assert.ok(!ownPath(U, `${U}/sub/x.jpg`));
  assert.ok(!ownPath(U, ""));
});

test("the application needs a file for every certificate (up to 10)", () => {
  const ok = parseCertFiles(U, JSON.stringify([{ name: " ISSA  CPT ", path: `${U}/c1.pdf` }, { name: "ISSA Nutritionist", path: `${U}/c2.jpg` }]));
  assert.deepEqual(ok, [{ name: "ISSA CPT", path: `${U}/c1.pdf` }, { name: "ISSA Nutritionist", path: `${U}/c2.jpg` }]);
  assert.equal(parseCertFiles(U, "[]"), "เพิ่มใบรับรองอย่างน้อย 1 ใบ พร้อมไฟล์");
  assert.equal(parseCertFiles(U, JSON.stringify([{ name: "ISSA CPT" }])), "แนบไฟล์ใบรับรองให้ครบทุกใบ (รูปหรือ PDF)");
  assert.equal(parseCertFiles(U, JSON.stringify([{ name: "ISSA CPT", path: `${OTHER}/c.pdf` }])), "แนบไฟล์ใบรับรองให้ครบทุกใบ (รูปหรือ PDF)");
  assert.match(String(parseCertFiles(U, JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ name: `Cert ${i}`, path: `${U}/c${i}.pdf` }))))), /ไม่เกิน 10/);
  assert.equal(parseCertFiles(U, "{oops"), "ข้อมูลใบรับรองไม่ถูกต้อง");
});

test("approval: certificates with a file count as checked; the old free-text list does not", () => {
  const p = pageFromApplication({ name: "โค้ชฝน", certification: "ISSA CPT", cert_files: [{ name: "ISSA CPT", path: `${U}/c1.pdf` }], experience_years: 5, specialties: "ลดไขมัน, ฟื้นฟูหลังคลอด, ลดไขมัน", about: null, social_url: null });
  assert.deepEqual(p.certs, [{ name: "ISSA CPT", path: `${U}/c1.pdf`, verified: true }]);
  assert.deepEqual(p.specialties, ["ลดไขมัน", "ฟื้นฟูหลังคลอด"]);
  const legacy = pageFromApplication({ name: "x", certification: "NASM CPT, ACE", cert_files: [], experience_years: 2, specialties: null, about: null, social_url: null });
  assert.deepEqual(legacy.certs, [{ name: "NASM CPT", verified: false }, { name: "ACE", verified: false }]);
  assert.deepEqual(publicCerts(p.certs), [{ name: "ISSA CPT", verified: true }], "the public page never carries a file path");
});

const page: CoachPage = {
  name: "โค้ชฝน วรรณษา", photo_path: `${U}/1.jpg`, headline: null, about: "สอนสายวิทย์", experience_years: 5, specialties: ["ลดไขมัน"],
  certs: [{ name: "ISSA CPT", path: `${U}/c1.pdf`, verified: true }, { name: "ACE", verified: false }], social_url: null,
};
const form = (x: Record<string, unknown> = {}) => ({ name: page.name, headline: "", about: page.about, experience_years: "5", specialties: "ลดไขมัน", social_url: "", ...x });

test("a change keeps only what differs, and nothing at all when nothing changed", () => {
  const none = profileChanges(U, page, form());
  assert.ok(typeof none !== "string" && !hasChanges(none));
  const c = profileChanges(U, page, form({ name: "โค้ชฝน วรรณษา สุขใจ", headline: "โค้ชคุณแม่หลังคลอด", specialties: "ลดไขมัน, ฟื้นฟูหลังคลอด" }));
  assert.deepEqual(c, { name: "โค้ชฝน วรรณษา สุขใจ", headline: "โค้ชคุณแม่หลังคลอด", specialties: ["ลดไขมัน", "ฟื้นฟูหลังคลอด"] });
  assert.equal(profileChanges(U, page, form({ social_url: "javascript:alert(1)" })), "ลิงก์ต้องขึ้นต้นด้วย https://");
  assert.equal(profileChanges(U, page, form({ photo_path: `${OTHER}/x.jpg` })), "รูปโปรไฟล์ไม่ถูกต้อง");
  assert.equal(profileChanges(U, page, form({ experience_years: "70" })), "ประสบการณ์ 0–60 ปี");
  assert.equal(profileChanges(U, page, form({ name: "x" })), "ใส่ชื่อที่แสดงอย่างน้อย 2 ตัวอักษร");
});

test("certificates in a change: kept ones stay as checked, a new one needs its file", () => {
  const same = profileChanges(U, page, form({ certs: JSON.stringify([{ name: "ISSA CPT" }, { name: "ACE" }]) }));
  assert.ok(typeof same !== "string" && !same.certs, "the same list is no change");
  assert.equal(profileChanges(U, page, form({ certs: JSON.stringify([{ name: "ISSA CPT" }, { name: "PN Level 1" }]) })), 'แนบไฟล์ของ "PN Level 1" (ใบใหม่ต้องมีไฟล์)');
  const add = profileChanges(U, page, form({ certs: JSON.stringify([{ name: "ISSA CPT" }, { name: "PN Level 1", path: `${U}/pn.pdf` }]) }));
  assert.ok(typeof add !== "string" && add.certs);
  const after = applyChanges(page, add as Exclude<typeof add, string>);
  assert.deepEqual(after.certs, [{ name: "ISSA CPT", path: `${U}/c1.pdf`, verified: true }, { name: "PN Level 1", path: `${U}/pn.pdf`, verified: true }], "approved: the new file is checked, ACE is gone");
  assert.deepEqual(droppedCertFiles(page.certs, after.certs), [], "ACE had no file to delete");
  const swap = mergeCerts(page.certs, [{ name: "ISSA CPT", path: `${U}/c1-new.jpg` }]);
  assert.deepEqual(droppedCertFiles(page.certs, swap), [`${U}/c1.pdf`], "a replaced file is deleted");
  const lines = describeChanges(page, add as Exclude<typeof add, string>);
  assert.ok(lines.some((l) => l.includes("PN Level 1")) && lines.some((l) => l.includes("เอาใบรับรองออก: ACE")), "the admin sees what changes");
});

test("an approved change: the photo only with the copy made public", () => {
  const c = { photo_path: `${U}/new.jpg`, about: null };
  const after = applyChanges(page, c, `${U}/public-1.jpg`);
  assert.equal(after.photo_path, `${U}/public-1.jpg`);
  assert.equal(after.about, null, "cleared text stays cleared");
  assert.equal(after.name, page.name);
  assert.deepEqual(splitList("a, b\nc, a, , d, e, f, g, h, i"), ["a", "b", "c", "d", "e", "f", "g", "h"], "unique, 8 at most");
});
