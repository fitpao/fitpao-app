import type { PaymentProvider } from "./types";

/**
 * Pay by bank transfer / PromptPay QR (6.64), the first way to take money before Beam is switched on.
 * The buyer is sent to the same pay page the test gateway uses; there it sees the company account and a QR,
 * transfers, and sends the slip. An admin checks the bank account and confirms (/admin/payments), which runs
 * applyPaymentEvent() like a gateway webhook. Nothing is activated until the admin confirms.
 */
export const transferProvider: PaymentProvider = {
  id: "transfer",
  async createCheckout({ paymentId, mockPath }) {
    return { providerRef: `transfer_${paymentId}`, redirectUrl: mockPath ?? `/client/billing/pay/${paymentId}` };
  },
  async parseWebhook() {
    return null; // no gateway calls back; the admin confirms
  },
};

/** the account shown to buyers; the env values override the defaults (Max's KBank account, 29 Nov 2026) */
export function transferAccount() {
  return {
    bank: process.env.TRANSFER_BANK?.trim() || "ธนาคารกสิกรไทย (KBank)",
    number: process.env.TRANSFER_ACCOUNT_NO?.trim() || "007-8-48426-8",
    name: process.env.TRANSFER_ACCOUNT_NAME?.trim() || "นาย อัคคณัฏฐ์ อินทรพรอุดม",
    qr: process.env.TRANSFER_QR_IMAGE?.trim() || "/brand/payment/promptpay-qr.webp",
    /** how long the admin usually takes to confirm, shown to the buyer */
    within: process.env.TRANSFER_CONFIRM_WITHIN?.trim() || "ภายใน 24 ชั่วโมง (ปกติไม่เกิน 2–3 ชั่วโมงในเวลาทำการ)",
  };
}

export type TransferKind = "payment" | "gym" | "pack" | "ad";

/** a short code the buyer writes in the transfer note so the admin can match it in the bank statement */
export const transferCode = (id: string) => `FP-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
