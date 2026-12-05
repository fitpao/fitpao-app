/**
 * The trainer's own receipts / tax invoices to their clients (README 6.67; pure, tested in trainer-receipt.test.ts).
 * Money in satang. VAT 7% (700 bps) only when the trainer is VAT-registered; prices are entered either with VAT
 * included (the usual for people) or before VAT.
 */
export interface ReceiptItem { desc: string; qty: number; unit_satang: number }
export const VAT_BPS = 700;

/** a Thai 13-digit tax/ID number with a correct check digit, or null */
export function cleanTaxId(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(s)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(s[12]) ? s : null;
}

export function lineTotal(i: ReceiptItem) { return Math.round(i.qty * i.unit_satang); }

/** subtotal (before VAT), VAT and the total for the items */
export function receiptTotals(items: ReceiptItem[], o: { vat: boolean; vatIncluded: boolean }) {
  const sum = items.reduce((a, i) => a + lineTotal(i), 0);
  if (!o.vat) return { subtotal: sum, vat: 0, total: sum, vatBps: 0 };
  if (o.vatIncluded) {
    const vat = Math.round((sum * VAT_BPS) / (10000 + VAT_BPS));
    return { subtotal: sum - vat, vat, total: sum, vatBps: VAT_BPS };
  }
  const vat = Math.round((sum * VAT_BPS) / 10000);
  return { subtotal: sum, vat, total: sum + vat, vatBps: VAT_BPS };
}

/** items from form fields desc_N / qty_N / price_N (baht); blank rows skipped; null if any row is wrong */
export function parseItems(get: (k: string) => string | null, max = 20): ReceiptItem[] | null {
  const out: ReceiptItem[] = [];
  for (let n = 0; n < max; n++) {
    const desc = (get(`desc_${n}`) ?? "").trim().slice(0, 200);
    const qtyRaw = (get(`qty_${n}`) ?? "").trim();
    const priceRaw = (get(`price_${n}`) ?? "").replace(/,/g, "").trim();
    if (!desc && !priceRaw) continue;
    const qty = qtyRaw ? Number(qtyRaw) : 1;
    const price = Number(priceRaw);
    if (!desc || !Number.isFinite(qty) || qty <= 0 || qty > 1000 || !/^\d+(\.\d{1,2})?$/.test(priceRaw) || price <= 0 || price > 10_000_000) return null;
    out.push({ desc, qty: Math.round(qty * 100) / 100, unit_satang: Math.round(price * 100) });
  }
  return out.length ? out : null;
}

const DIGIT = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const PLACE = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
function readInt(n: number): string {
  if (n === 0) return "";
  if (n >= 1_000_000) return readInt(Math.floor(n / 1_000_000)) + "ล้าน" + readInt(n % 1_000_000);
  const s = String(n);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]), pos = s.length - 1 - i;
    if (d === 0) continue;
    if (pos === 1 && d === 1) out += "สิบ";
    else if (pos === 1 && d === 2) out += "ยี่สิบ";
    else if (pos === 0 && d === 1 && s.length > 1) out += "เอ็ด";
    else out += DIGIT[d] + PLACE[pos];
  }
  return out;
}
/** the amount in Thai words, as written on receipts: 1,250.50 → หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์ */
export function bahtText(satang: number): string {
  const baht = Math.floor(satang / 100), st = satang % 100;
  if (baht === 0 && st === 0) return "ศูนย์บาทถ้วน";
  return (baht ? readInt(baht) + "บาท" : "") + (st ? readInt(st) + "สตางค์" : "ถ้วน");
}

export const PAID_BY: Record<string, string> = { transfer: "โอนเงิน/พร้อมเพย์", cash: "เงินสด", card: "บัตร", app: "ชำระผ่านแอปฟิตเป้า", other: "อื่นๆ" };
export const DOC_TITLE = { receipt: "ใบเสร็จรับเงิน", tax_invoice: "ใบเสร็จรับเงิน/ใบกำกับภาษี" } as const;
