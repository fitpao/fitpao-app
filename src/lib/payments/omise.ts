import type { PaymentProvider } from "./types";

/**
 * Omise / Opn Payments — PromptPay QR (THB 20 – 150,000, QR หมดอายุภายใน 24 ชม.)
 * Flow: สร้าง charge ด้วย source[type]=promptpay → ได้รูป QR → ลูกค้าสแกนจ่าย →
 *       Omise ส่ง webhook "charge.complete" → เรา "ดึง charge ซ้ำจาก API" เพื่อยืนยันสถานะ (ตามคำแนะนำของ Omise)
 *
 * ตั้งค่า: Dashboard → Webhooks → {SITE_URL}/api/payments/webhook/omise
 * ⚠️ จุดที่ต้องทำต่อ: หน้าแสดง QR (ตอนนี้ redirect ไปที่รูป QR ตรง ๆ) และการ poll สถานะระหว่างรอจ่าย
 */
const auth = () => {
  const key = process.env.OMISE_SECRET_KEY;
  if (!key) throw new Error("Missing OMISE_SECRET_KEY");
  return `Basic ${Buffer.from(`${key}:`).toString("base64")}`;
};

async function omise(path: string, init?: RequestInit) {
  const res = await fetch(`https://api.omise.co${path}`, {
    ...init,
    headers: { Authorization: auth(), "Content-Type": "application/x-www-form-urlencoded", ...init?.headers },
  });
  const json = await res.json();
  if (!res.ok || json.object === "error") throw new Error(json.message ?? "Omise error");
  return json;
}

export const omiseProvider: PaymentProvider = {
  id: "omise",

  async createCheckout(input) {
    const charge = await omise("/charges", {
      method: "POST",
      body: new URLSearchParams({
        amount: String(input.amountSatang),
        currency: "THB",
        "source[type]": "promptpay",
        description: input.description,
        "metadata[payment_id]": input.paymentId,
      }),
    });
    const qr = charge.source?.scannable_code?.image?.download_uri as string | undefined;
    if (!qr) throw new Error("Omise did not return a PromptPay QR code");
    // TODO: เปลี่ยนเป็นหน้าของเราเอง เช่น /client/billing/qr/[paymentId] ที่แสดง QR + เช็คสถานะทุก 3 วิ
    return { providerRef: charge.id, redirectUrl: qr };
  },

  async parseWebhook(request) {
    const event = await request.json();
    if (event.key !== "charge.complete" || !event.data?.id) return null;
    // the id goes into an API path called with the secret key: only a real charge id is accepted
    if (typeof event.data.id !== "string" || !/^chrg_[A-Za-z0-9_]{1,64}$/.test(event.data.id)) throw new Error("Invalid charge id");
    // อย่าเชื่อ payload ตรง ๆ — ดึง charge จาก API ด้วย secret key เพื่อยืนยัน
    const charge = await omise(`/charges/${encodeURIComponent(event.data.id)}`);
    const base = {
      provider: "omise" as const, providerRef: charge.id, paymentId: charge.metadata?.payment_id,
      amountSatang: typeof charge.amount === "number" ? charge.amount : undefined,
      currency: typeof charge.currency === "string" ? charge.currency : undefined,
      raw: event,
    };
    if (charge.status === "successful") return { ...base, status: "succeeded" };
    if (charge.status === "failed" || charge.status === "expired") return { ...base, status: "failed" };
    return null;
  },
};
