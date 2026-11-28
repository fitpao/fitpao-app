import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentEvent, PaymentProvider } from "./types";

/**
 * Beam Checkout (beamcheckout.com) — หน้าชำระเงินสำเร็จรูปผ่าน Payment Link
 * รองรับ PromptPay QR บัตรเครดิต/เดบิต e-wallet และ mobile banking ตามที่เปิดไว้ในบัญชี Beam
 *
 * Flow: สร้าง payment link (ยอด = สตางค์, referenceId = id ในตาราง payments ของเรา)
 *       → พาลูกค้าไปหน้า Beam → จ่ายเสร็จ Beam พากลับมาที่ redirectUrl
 *       → Beam ส่ง webhook "payment_link.paid" (ลงลายเซ็น HMAC-SHA256 ใน X-Beam-Signature)
 *       → เรา "ดึง payment link ซ้ำจาก API" ด้วย API key เพื่อยืนยันสถานะและยอดก่อนเปิดแพ็กเกจ
 *       ถ้า webhook มาช้า หน้า /client/billing ที่ลูกค้ากลับมาก็ถามสถานะจาก Beam เองอีกทาง (lookup)
 *
 * ตั้งค่า (Lighthouse → Developers):
 *   BEAM_MERCHANT_ID, BEAM_API_KEY      — สร้าง API key (ใช้ฝั่ง server เท่านั้น)
 *   BEAM_WEBHOOK_SECRET                 — HMAC key (base64) ของ webhook
 *   BEAM_ENV=playground | production    — playground ใช้ทดสอบโดยไม่มีเงินจริง (คีย์คนละชุดกับ production)
 *   BEAM_METHODS (ไม่บังคับ)            — เช่น "qrPromptPay,card" ถ้าไม่ใส่ ใช้ช่องทางตามที่ตั้งไว้ในบัญชี Beam
 *   Webhook URL: {SITE_URL}/api/payments/webhook/beam  (event: payment_link.paid)
 * เอกสาร: https://docs.beamcheckout.com
 */

const API = {
  production: "https://api.beamcheckout.com",
  playground: "https://playground.api.beamcheckout.com",
} as const;

export const BEAM_METHOD_KEYS = ["card", "qrPromptPay", "eWallets", "mobileBanking", "cardInstallments", "buyNowPayLater"] as const;
type BeamMethod = (typeof BEAM_METHOD_KEYS)[number];

/** Beam link ids are short random strings; anything else never reaches an API path */
const LINK_ID = /^[A-Za-z0-9_-]{1,64}$/;

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}

export function beamBaseUrl(mode = process.env.BEAM_ENV) {
  return mode === "playground" ? API.playground : API.production;
}

/** linkSettings from BEAM_METHODS; undefined = use the defaults set in the Beam account */
export function beamLinkSettings(list = process.env.BEAM_METHODS) {
  const wanted = (list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!wanted.length) return undefined;
  const unknown = wanted.filter((m) => !(BEAM_METHOD_KEYS as readonly string[]).includes(m));
  if (unknown.length) throw new Error(`Unknown BEAM_METHODS: ${unknown.join(", ")}`);
  // Beam turns off every group that is not sent, so each one is listed explicitly
  return Object.fromEntries(BEAM_METHOD_KEYS.map((k) => [k, { isEnabled: wanted.includes(k as BeamMethod) }]));
}

/** X-Beam-Signature = base64(HMAC-SHA256(base64-decoded key, raw body)) — compared in constant time */
export function verifyBeamSignature(rawBody: string, signature: string | null, secretBase64: string) {
  if (!signature) return false;
  const expected = createHmac("sha256", Buffer.from(secretBase64, "base64")).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature.trim(), "base64");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function beam(path: string, init?: RequestInit & { idempotencyKey?: string }) {
  const auth = Buffer.from(`${env("BEAM_MERCHANT_ID")}:${env("BEAM_API_KEY")}`).toString("base64");
  const res = await fetch(`${beamBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
      ...(init?.idempotencyKey ? { "x-beam-idempotency-key": init.idempotencyKey } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new Error(`Beam ${res.status}: ${typeof json.message === "string" ? json.message : text.slice(0, 200)}`);
  return json;
}

interface BeamLink {
  id?: string;
  paymentLinkId?: string;
  status?: string;
  url?: string;
  order?: { netAmount?: number; currency?: string; referenceId?: string };
}

/** Our view of a payment link as Beam's API reports it (never the webhook body itself) */
export function eventFromLink(link: BeamLink, raw: unknown): PaymentEvent | null {
  const id = link.id ?? link.paymentLinkId;
  if (!id) return null;
  const base = {
    provider: "beam" as const,
    providerRef: id,
    paymentId: link.order?.referenceId,
    amountSatang: typeof link.order?.netAmount === "number" ? link.order.netAmount : undefined,
    currency: typeof link.order?.currency === "string" ? link.order.currency : undefined,
    raw,
  };
  if (link.status === "PAID") return { ...base, status: "succeeded" };
  if (link.status === "EXPIRED" || link.status === "DISABLED") return { ...base, status: "failed" };
  return null; // ACTIVE = not paid yet; VOIDED/REFUNDED are handled from the admin refund flow
}

async function fetchLink(id: string) {
  if (!LINK_ID.test(id)) throw new Error("Invalid Beam payment link id");
  return (await beam(`/api/v1/payment-links/${encodeURIComponent(id)}`)) as BeamLink;
}

export const beamProvider: PaymentProvider = {
  id: "beam",

  async createCheckout(input) {
    const description = input.description.slice(0, 100);
    const linkSettings = beamLinkSettings();
    const link = (await beam("/api/v1/payment-links", {
      method: "POST",
      idempotencyKey: input.paymentId, // one link per payment row, even if the request is retried
      body: JSON.stringify({
        order: {
          currency: "THB",
          netAmount: input.amountSatang,
          description,
          referenceId: input.paymentId,
          orderItems: [{ itemName: description, price: input.amountSatang, quantity: 1 }],
        },
        ...(linkSettings ? { linkSettings } : {}),
        redirectUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        collectDeliveryAddress: false,
        // unpaid checkouts are hidden after a day on the billing page, so the link lives as long
        expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      }),
    })) as BeamLink;

    const id = link.id ?? link.paymentLinkId;
    if (!id || !link.url) throw new Error("Beam did not return a payment link");
    const url = new URL(link.url);
    // the customer is only ever sent to Beam's own checkout
    if (url.protocol !== "https:" || !(url.hostname === "beamcheckout.com" || url.hostname.endsWith(".beamcheckout.com"))) {
      throw new Error("Unexpected Beam checkout URL");
    }
    return { providerRef: id, redirectUrl: url.toString() };
  },

  async parseWebhook(request) {
    const raw = await request.text(); // the signature covers the exact bytes Beam sent
    if (!verifyBeamSignature(raw, request.headers.get("x-beam-signature"), env("BEAM_WEBHOOK_SECRET"))) {
      throw new Error("Invalid Beam signature");
    }
    if (request.headers.get("x-beam-event") !== "payment_link.paid") return null;
    const body = JSON.parse(raw) as BeamLink & { data?: BeamLink };
    const sent = body.data ?? body;
    const id = sent.paymentLinkId ?? sent.id;
    if (typeof id !== "string") throw new Error("Beam webhook without a payment link id");
    // even a signed body is double-checked: ask Beam's API for the link's real state and amount
    return eventFromLink(await fetchLink(id), { event: "payment_link.paid", body });
  },

  async lookup(providerRef) {
    return eventFromLink(await fetchLink(providerRef), { lookup: true });
  },
};
