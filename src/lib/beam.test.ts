// Beam Checkout provider (no network: fetch is replaced in each test): npm run test:logic
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beamBaseUrl, beamLinkSettings, beamProvider, eventFromLink, verifyBeamSignature } from "./payments/beam";

const KEY = Buffer.from("fitpao-test-hmac-key-32-bytes!!!").toString("base64");
const sign = (body: string, key = KEY) => createHmac("sha256", Buffer.from(key, "base64")).update(body, "utf8").digest("base64");
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
function setEnv() {
  Object.assign(process.env, { BEAM_MERCHANT_ID: "m_fitpao", BEAM_API_KEY: "secret-key", BEAM_WEBHOOK_SECRET: KEY, BEAM_ENV: "playground" });
  delete process.env.BEAM_METHODS;
}

test("webhook signature: HMAC-SHA256 of the exact body with the base64 key, base64 out", () => {
  const body = '{"paymentLinkId":"rGtqz6DafS","status":"PAID"}';
  assert.ok(verifyBeamSignature(body, sign(body), KEY));
  assert.ok(!verifyBeamSignature(body + " ", sign(body), KEY), "one changed byte fails");
  assert.ok(!verifyBeamSignature(body, sign(body, Buffer.from("other").toString("base64")), KEY), "wrong key fails");
  assert.ok(!verifyBeamSignature(body, null, KEY), "missing header fails");
  assert.ok(!verifyBeamSignature(body, "not base64!!", KEY));
  assert.ok(!verifyBeamSignature(body, "", KEY));
});

test("settings: base URL and payment methods", () => {
  assert.equal(beamBaseUrl("playground"), "https://playground.api.beamcheckout.com");
  assert.equal(beamBaseUrl("production"), "https://api.beamcheckout.com");
  assert.equal(beamBaseUrl(undefined), "https://api.beamcheckout.com", "unset means the real API");
  assert.equal(beamLinkSettings(""), undefined, "empty = account defaults");
  const s = beamLinkSettings("qrPromptPay, card") as Record<string, { isEnabled: boolean }>;
  assert.deepEqual([s.qrPromptPay.isEnabled, s.card.isEnabled, s.eWallets.isEnabled, s.buyNowPayLater.isEnabled], [true, true, false, false], "every group sent, unlisted ones off");
  assert.throws(() => beamLinkSettings("promptpay"), /Unknown BEAM_METHODS/);
});

test("link status → payment event", () => {
  const link = { id: "rGtqz6DafS", status: "PAID", order: { netAmount: 290000, currency: "THB", referenceId: "11111111-1111-4111-8111-111111111111" } };
  assert.deepEqual(
    { ...eventFromLink(link, null)!, raw: undefined },
    { provider: "beam", providerRef: "rGtqz6DafS", paymentId: link.order.referenceId, amountSatang: 290000, currency: "THB", status: "succeeded", raw: undefined },
  );
  assert.equal(eventFromLink({ ...link, status: "ACTIVE" }, null), null, "not paid yet");
  assert.equal(eventFromLink({ ...link, status: "EXPIRED" }, null)!.status, "failed");
  assert.equal(eventFromLink({ status: "PAID" }, null), null, "no id");
});

test("checkout: one payment link per payment, amount in satang, only Beam's own checkout URL", async () => {
  setEnv();
  let seen: { url: string; init: RequestInit } | null = null;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "rGtqz6DafS", url: "https://playground-pay.beamcheckout.com/m_fitpao/rGtqz6DafS" }), { status: 200 });
  }) as typeof fetch;
  const out = await beamProvider.createCheckout({
    paymentId: "11111111-1111-4111-8111-111111111111", amountSatang: 290000, description: "ฟิตเป้า แพ็กเกจ รายเดือน",
    successUrl: "https://fitpao.example/client/billing?status=success", cancelUrl: "https://fitpao.example/client/billing?status=canceled",
  });
  assert.deepEqual(out, { providerRef: "rGtqz6DafS", redirectUrl: "https://playground-pay.beamcheckout.com/m_fitpao/rGtqz6DafS" });
  const req = seen!;
  assert.equal(req.url, "https://playground.api.beamcheckout.com/api/v1/payment-links");
  const h = req.init.headers as Record<string, string>;
  assert.equal(h.Authorization, `Basic ${Buffer.from("m_fitpao:secret-key").toString("base64")}`);
  assert.equal(h["x-beam-idempotency-key"], "11111111-1111-4111-8111-111111111111");
  const body = JSON.parse(String(req.init.body));
  assert.deepEqual([body.order.netAmount, body.order.currency, body.order.referenceId], [290000, "THB", "11111111-1111-4111-8111-111111111111"]);
  assert.equal(body.order.orderItems[0].price, 290000);
  assert.equal(body.linkSettings, undefined, "methods come from the Beam account unless BEAM_METHODS is set");
  assert.ok(new Date(body.expiresAt).getTime() > Date.now());

  globalThis.fetch = (async () => new Response(JSON.stringify({ id: "x1", url: "https://evil.example/pay" }), { status: 200 })) as typeof fetch;
  await assert.rejects(beamProvider.createCheckout({ paymentId: "p", amountSatang: 100, description: "x", successUrl: "s", cancelUrl: "c" }), /Unexpected Beam checkout URL/);
  globalThis.fetch = (async () => new Response('{"message":"bad key"}', { status: 401 })) as typeof fetch;
  await assert.rejects(beamProvider.createCheckout({ paymentId: "p", amountSatang: 100, description: "x", successUrl: "s", cancelUrl: "c" }), /Beam 401: bad key/);
});

test("webhook: signed, then double-checked against Beam's API", async () => {
  setEnv();
  const paid = { id: "rGtqz6DafS", status: "PAID", order: { netAmount: 290000, currency: "THB", referenceId: "pay-1" } };
  let calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(paid), { status: 200 });
  }) as typeof fetch;
  const hook = (body: string, headers: Record<string, string>) => new Request("https://fitpao.example/api/payments/webhook/beam", { method: "POST", body, headers });

  // the body claims 1 baht, Beam's API says 2,900: the API wins (and our amount check then decides)
  const body = JSON.stringify({ paymentLinkId: "rGtqz6DafS", status: "PAID", order: { netAmount: 100, currency: "THB", referenceId: "pay-1" } });
  const ev = await beamProvider.parseWebhook(hook(body, { "X-Beam-Signature": sign(body), "X-Beam-Event": "payment_link.paid" }));
  assert.equal(ev!.status, "succeeded");
  assert.equal(ev!.amountSatang, 290000);
  assert.deepEqual(calls, ["https://playground.api.beamcheckout.com/api/v1/payment-links/rGtqz6DafS"]);

  calls = [];
  await assert.rejects(beamProvider.parseWebhook(hook(body, { "X-Beam-Signature": sign(body + "x"), "X-Beam-Event": "payment_link.paid" })), /Invalid Beam signature/);
  await assert.rejects(beamProvider.parseWebhook(hook(body, { "X-Beam-Event": "payment_link.paid" })), /Invalid Beam signature/, "unsigned");
  assert.equal(await beamProvider.parseWebhook(hook(body, { "X-Beam-Signature": sign(body), "X-Beam-Event": "charge.succeeded" })), null, "other events ignored");
  const sneaky = JSON.stringify({ paymentLinkId: "../../refunds", status: "PAID" });
  await assert.rejects(beamProvider.parseWebhook(hook(sneaky, { "X-Beam-Signature": sign(sneaky), "X-Beam-Event": "payment_link.paid" })), /Invalid Beam payment link id/);
  assert.deepEqual(calls, [], "nothing fetched for rejected webhooks");

  // the return page asks Beam directly
  const looked = await beamProvider.lookup!("rGtqz6DafS");
  assert.equal(looked!.paymentId, "pay-1");
});
