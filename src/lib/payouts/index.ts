import "server-only";
import { activeProviderId, mockAllowed } from "@/lib/payments";
import { keyFrom } from "./seal";

/**
 * Where the money goes out.
 * - by hand (the launch choice): the full account number is kept sealed with BANK_ACCOUNT_KEY (seal.ts); the admin
 *   opens it on หลังบ้าน → ถอนเงิน (each look is audited), transfers from the bank app, then presses "โอนแล้ว"
 * - mock: test mode, transfers are completed by hand from the earnings page
 * - omise / stripe: register a recipient and create transfers automatically — not wired yet: test with the
 *   provider's sandbox before turning on.
 */
export const bankKey = () => keyFrom(process.env.BANK_ACCOUNT_KEY);
export const BANK_KEY_MISSING = "ยังไม่ได้ตั้งค่าการเก็บเลขบัญชี (BANK_ACCOUNT_KEY) จึงยังเพิ่มบัญชีรับเงินไม่ได้ ติดต่อผู้ดูแลระบบ";
export interface PayoutProvider {
  registerRecipient(input: { trainerId: string; bankCode: string; accountNumber: string; holderName: string; email?: string }): Promise<string | null>;
  transfer(input: { payoutId: string; recipientId: string | null; amountSatang: number }): Promise<string | null>;
}

const mock: PayoutProvider = {
  async registerRecipient() {
    return null;
  },
  async transfer() {
    return null;
  },
};

export function payoutProvider(): PayoutProvider | null {
  return payoutsAreMock() ? mock : null;
}
export const payoutsAreMock = () => activeProviderId() === "mock" && mockAllowed();
