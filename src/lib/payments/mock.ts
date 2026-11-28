import type { PaymentProvider } from "./types";

/**
 * Gateway จำลอง: พาไปหน้า /client/billing/pay/[paymentId] ที่มีปุ่ม "จ่ายสำเร็จ/ไม่สำเร็จ"
 * ทั้งสองปุ่มเรียก applyPaymentEvent() ตัวเดียวกับที่ webhook จริงใช้ → ทดสอบ flow ได้ครบโดยไม่ต้องมีบัญชี gateway
 */
export const mockProvider: PaymentProvider = {
  id: "mock",
  async createCheckout({ paymentId, mockPath }) {
    return { providerRef: `mock_${paymentId}`, redirectUrl: mockPath ?? `/client/billing/pay/${paymentId}` };
  },
  async parseWebhook() {
    // mock ไม่รับ webhook จากภายนอก
    return null;
  },
};
