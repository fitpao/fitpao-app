import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAccount, crc16, formatAccountNo, imageKind, isThaiQr, qrWithAmount, slipPathOk, tlv, transferCode } from "./transfer";

// the owner's K+ QR (README 6.63), as read from the picture
const KPLUS = "00020101021129390016A000000677010111031500499900299435753037645802TH63040D41";

test("transfer: account number shown in the bank's way", () => {
  assert.equal(formatAccountNo("0078484268"), "007-8-48426-8");
  assert.equal(formatAccountNo("007-8-48426-8"), "007-8-48426-8");
  assert.equal(formatAccountNo("123456789012"), "123456789012");
});

test("transfer: the admin's account form", () => {
  assert.deepEqual(cleanAccount({ bank: " ธนาคาร  กสิกรไทย ", accountNo: "007-8-48426-8", accountName: "นาย  ก ข" }), { ok: true, bank: "ธนาคาร กสิกรไทย", accountNo: "0078484268", accountName: "นาย ก ข" });
  assert.equal(cleanAccount({ bank: "ก", accountNo: "0078484268", accountName: "นาย ก" }).ok, false);
  assert.equal(cleanAccount({ bank: "กสิกร", accountNo: "12345", accountName: "นาย ก" }).ok, false);
  assert.equal(cleanAccount({ bank: "กสิกร", accountNo: "0078484268", accountName: "" }).ok, false);
  assert.equal(cleanAccount({ bank: "กสิกร", accountNo: "00784842ab", accountName: "นาย ก" }).ok, false);
});

test("transfer: Thai QR checksum and reading", () => {
  assert.equal(crc16(KPLUS.slice(0, -4)), "0D41");
  assert.equal(crc16("123456789"), "29B1"); // CRC-16/CCITT-FALSE check value
  assert.ok(isThaiQr(KPLUS));
  assert.equal(isThaiQr(KPLUS.slice(0, -1) + "2"), false, "a wrong checksum");
  assert.equal(isThaiQr("hello"), false);
  assert.equal(isThaiQr(null), false);
  assert.equal(tlv("0002"), null, "a field longer than the text");
});

test("transfer: QR with the amount — one-time, the amount fixed, checksum right, the account kept", () => {
  const q = qrWithAmount(KPLUS, 159000)!;
  assert.ok(isThaiQr(q));
  const f = new Map(tlv(q)!);
  assert.equal(f.get("01"), "12");
  assert.equal(f.get("54"), "1590.00");
  assert.equal(f.get("29"), new Map(tlv(KPLUS)!).get("29"));
  assert.equal(f.get("58"), "TH");
  assert.equal(q, "00020101021229390016A000000677010111031500499900299435753037645407" + "1590.00" + "5802TH6304" + crc16(q.slice(0, -4)));
  // an amount already in the QR is replaced, not doubled
  assert.equal(new Map(tlv(qrWithAmount(q, 5050)!)!).get("54"), "50.50");
  assert.equal(qrWithAmount(KPLUS, 0), null);
  assert.equal(qrWithAmount(KPLUS, 12.5), null);
  assert.equal(qrWithAmount("nope", 100), null);
});

test("transfer: a slip is a picture by its bytes, kept in the payer's folder", () => {
  assert.equal(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), "jpg");
  assert.equal(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), "png");
  assert.equal(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "webp");
  assert.equal(imageKind(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), "heic");
  assert.equal(imageKind(new TextEncoder().encode("%PDF-1.7 hello")), null);
  assert.equal(imageKind(new TextEncoder().encode("<svg xmlns=")), null);
  const me = "0000000c-0000-4000-8000-0000000000c1";
  assert.ok(slipPathOk(`${me}/1764400000000-1a2b3c4d.jpg`, me));
  assert.equal(slipPathOk(`${me}/../x/1764400000000-1a2b3c4d.jpg`, me), false);
  assert.equal(slipPathOk(`0000000c-0000-4000-8000-0000000000c2/1764400000000-1a2b3c4d.jpg`, me), false);
  assert.equal(slipPathOk(`${me}/1764400000000-1a2b3c4d.svg`, me), false);
  assert.equal(transferCode("a1b2c3d4-0000-4000-8000-000000000000"), "FP-A1B2C3");
});
