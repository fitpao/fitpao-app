import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentProvider } from "./types";

/**
 * Stripe Checkout (โหมด payment) รองรับบัตร + PromptPay สำหรับบัญชี Stripe ประเทศไทย
 * เรียก REST API ตรงด้วย fetch จึงไม่ต้องติดตั้ง SDK (จะเปลี่ยนไปใช้แพ็กเกจ `stripe` ก็ได้)
 *
 * ตั้งค่า: เปิด PromptPay ใน Stripe Dashboard → Settings → Payment methods
 *          เพิ่ม webhook endpoint: {SITE_URL}/api/payments/webhook/stripe
 *          events: checkout.session.completed, checkout.session.async_payment_succeeded,
 *                  checkout.session.async_payment_failed, checkout.session.expired
 * ⚠️ โค้ดนี้เป็นจุดเริ่มต้น — ทดสอบกับ Stripe test mode + `stripe listen` ก่อนใช้จริง
 */
const secret = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Missing STRIPE_SECRET_KEY");
  return key;
};

export const stripeProvider: PaymentProvider = {
  id: "stripe",

  async createCheckout(input) {
    const body = new URLSearchParams({
      mode: "payment",
      client_reference_id: input.paymentId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "payment_method_types[0]": "card",
      "payment_method_types[1]": "promptpay",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "thb",
      "line_items[0][price_data][unit_amount]": String(input.amountSatang),
      "line_items[0][price_data][product_data][name]": input.description,
      "metadata[payment_id]": input.paymentId,
    });
    if (input.customerEmail) body.set("customer_email", input.customerEmail);

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret()}`, "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const session = await res.json();
    if (!res.ok) throw new Error(session?.error?.message ?? "Stripe error");
    return { providerRef: session.id, redirectUrl: session.url };
  },

  async parseWebhook(request) {
    const payload = await request.text();
    const header = request.headers.get("stripe-signature") ?? "";
    const whSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!whSecret) throw new Error("Missing STRIPE_WEBHOOK_SECRET");

    // ตรวจลายเซ็น: HMAC-SHA256 ของ "{timestamp}.{payload}"
    const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
    const expected = createHmac("sha256", whSecret).update(`${parts.t}.${payload}`).digest("hex");
    const given = Buffer.from(parts.v1 ?? "", "hex");
    const valid = given.length === expected.length / 2 && timingSafeEqual(given, Buffer.from(expected, "hex"));
    const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
    if (!valid || !fresh) throw new Error("Invalid Stripe signature");

    const event = JSON.parse(payload);
    const session = event.data?.object;
    const base = {
      provider: "stripe" as const, providerRef: session?.id, paymentId: session?.client_reference_id,
      amountSatang: typeof session?.amount_total === "number" ? session.amount_total : undefined,
      currency: typeof session?.currency === "string" ? session.currency : undefined,
      raw: event,
    };

    switch (event.type) {
      case "checkout.session.completed":
        // PromptPay/บัตรส่วนใหญ่จ่ายเสร็จทันที; ถ้ายัง unpaid ให้รอ async_payment_succeeded
        return session.payment_status === "paid" ? { ...base, status: "succeeded" } : null;
      case "checkout.session.async_payment_succeeded":
        return { ...base, status: "succeeded" };
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired":
        return { ...base, status: "failed" };
      default:
        return null;
    }
  },
};
