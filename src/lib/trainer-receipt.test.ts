// the trainer's receipts (README 6.67): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bahtText, cleanTaxId, parseItems, receiptTotals } from "./trainer-receipt";
import { cleanStrokes, toStrokes } from "./signature";

test("Thai tax ID check digit", () => {
  assert.equal(cleanTaxId("1-1017-00230-70-8"), "1101700230708", "dashes and spaces are fine");
  assert.equal(cleanTaxId("1101700230709"), null);
  assert.equal(cleanTaxId("0105536092641"), "0105536092641");
  assert.equal(cleanTaxId("0105536092642"), null, "wrong check digit");
  assert.equal(cleanTaxId("12345"), null);
});

test("VAT included, excluded, or none", () => {
  const items = [{ desc: "เทรน 10 ครั้ง", qty: 1, unit_satang: 1070000 }];
  assert.deepEqual(receiptTotals(items, { vat: true, vatIncluded: true }), { subtotal: 1000000, vat: 70000, total: 1070000, vatBps: 700 });
  assert.deepEqual(receiptTotals(items, { vat: true, vatIncluded: false }), { subtotal: 1070000, vat: 74900, total: 1144900, vatBps: 700 });
  assert.deepEqual(receiptTotals(items, { vat: false, vatIncluded: true }), { subtotal: 1070000, vat: 0, total: 1070000, vatBps: 0 });
  const t = receiptTotals([{ desc: "x", qty: 3, unit_satang: 33333 }], { vat: true, vatIncluded: true });
  assert.equal(t.subtotal + t.vat, t.total);
});

test("items from the form", () => {
  const f: Record<string, string> = { desc_0: "เทรนส่วนตัว", qty_0: "10", price_0: "1,200", desc_2: "ค่าเดินทาง", price_2: "150.50" };
  assert.deepEqual(parseItems((k) => f[k] ?? null), [{ desc: "เทรนส่วนตัว", qty: 10, unit_satang: 120000 }, { desc: "ค่าเดินทาง", qty: 1, unit_satang: 15050 }]);
  assert.equal(parseItems((k) => ({ desc_0: "x", price_0: "-5" } as Record<string, string>)[k] ?? null), null);
  assert.equal(parseItems((k) => ({ price_0: "100" } as Record<string, string>)[k] ?? null), null, "a price needs a description");
  assert.equal(parseItems(() => null), null);
});

test("amounts in Thai words", () => {
  assert.equal(bahtText(125050), "หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์");
  assert.equal(bahtText(2100), "ยี่สิบเอ็ดบาทถ้วน");
  assert.equal(bahtText(1100), "สิบเอ็ดบาทถ้วน");
  assert.equal(bahtText(100_000_000), "หนึ่งล้านบาทถ้วน");
  assert.equal(bahtText(1_100_000_00), "หนึ่งล้านหนึ่งแสนบาทถ้วน");
  assert.equal(bahtText(5), "ห้าสตางค์");
});

test("signatures: a real drawing only", () => {
  const line = Array.from({ length: 20 }, (_, i) => ({ x: 10 + i * 10, y: 50 + (i % 5) * 5 }));
  const s = toStrokes([line], 300, 100);
  assert.match(s, /^M20 100L40 /);
  assert.equal(cleanStrokes(s), s);
  assert.equal(cleanStrokes("M1 1L2 2"), null, "a dot");
  assert.equal(cleanStrokes(s + "<script>"), null);
  assert.equal(cleanStrokes("M700 10" + s.slice(s.indexOf("L"))), null, "outside the box");
});

test("when a session can be signed", async () => {
  const { signMode } = await import("./signature");
  const { canCheckIn } = await import("./onsite");
  const start = Date.parse("2026-12-05T10:00:00+07:00");
  const at = new Date(start).toISOString();
  assert.equal(signMode({ status: "booked", starts_at: at }, start - 10 * 60_000, canCheckIn), "checkin");
  assert.equal(signMode({ status: "booked", starts_at: at }, start - 3 * 3600_000, canCheckIn), null, "too early");
  assert.equal(signMode({ status: "done", starts_at: at }, start + 2 * 3600_000, canCheckIn), "after");
  assert.equal(signMode({ status: "done", starts_at: at, signed_at: at }, start + 3600_000, canCheckIn), null, "signed once");
  assert.equal(signMode({ status: "done", starts_at: at }, start + 25 * 3600_000, canCheckIn), null);
  assert.equal(signMode({ status: "canceled", starts_at: at }, start, canCheckIn), null);
});
