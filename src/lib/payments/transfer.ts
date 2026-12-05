import type { PaymentProvider } from "./types";

/**
 * Bank transfer or QR (README 6.63): no gateway. The buyer goes to /pay/transfer/[id] (the account, the QR with the amount
 * and a place for the slip); an admin approves the slip at หลังบ้าน → รับโอนเงิน, which hands the same "succeeded" event to
 * applyPaymentEvent() that a gateway's webhook did. Nothing arrives by webhook.
 */
export const transferProvider: PaymentProvider = {
  id: "transfer",
  async createCheckout({ paymentId }) {
    return { providerRef: `transfer_${paymentId}`, redirectUrl: `/pay/transfer/${paymentId}` };
  },
  async parseWebhook() {
    return null;
  },
};
