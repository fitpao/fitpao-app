export type ProviderId = "mock" | "stripe" | "omise" | "beam" | "transfer";

export interface CheckoutInput {
  paymentId: string; // id ในตาราง payments ของเรา — ส่งไปเป็น reference ให้ gateway
  amountSatang: number;
  description: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
  /** test mode only: where the mock gateway sends the buyer (gym orders have their own page) */
  mockPath?: string;
}

export interface CheckoutResult {
  providerRef: string; // id ฝั่ง gateway (checkout session / charge) — ใช้จับคู่ตอน webhook
  redirectUrl: string; // หน้าที่จะพาลูกค้าไปจ่าย
}

export interface PaymentEvent {
  provider: ProviderId;
  providerRef?: string;
  paymentId?: string;
  status: "succeeded" | "failed";
  /** what the gateway says was charged; checked against our payment row before anything is activated */
  amountSatang?: number;
  currency?: string;
  raw: unknown;
}

/** ทุก gateway ต้องทำ 2 อย่างนี้ — เพิ่ม gateway ใหม่ได้โดยไม่ต้องแก้หน้าเว็บ */
export interface PaymentProvider {
  id: ProviderId;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** ตรวจความถูกต้องของ webhook และแปลงเป็น PaymentEvent (คืน null ถ้าเป็น event ที่ไม่สนใจ) */
  parseWebhook(request: Request): Promise<PaymentEvent | null>;
  /** (ไม่บังคับ) ถามสถานะจาก gateway ตรง ๆ ด้วย providerRef — ใช้ตอนลูกค้ากลับมาจากหน้าจ่ายก่อน webhook มาถึง */
  lookup?(providerRef: string): Promise<PaymentEvent | null>;
}
