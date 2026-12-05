import { test } from "node:test";
import assert from "node:assert/strict";
import { goLiveChecks } from "./go-live";

const ready = {
  NEXT_PUBLIC_SITE_URL: "https://fitpao.app", PAYMENT_PROVIDER: "beam", BEAM_ENV: "production", BEAM_MERCHANT_ID: "m", BEAM_API_KEY: "k", BEAM_WEBHOOK_SECRET: "s",
  BANK_ACCOUNT_KEY: "x", CRON_SECRET: "c", RESEND_API_KEY: "r", EMAIL_FROM: "a@b.c", BUSINESS_NAME: "n", BUSINESS_ADDRESS: "a", BUSINESS_TAX_ID: "t",
  CONTACT_EMAIL: "c@d.e", DPO_EMAIL: "d@d.e", SENTRY_DSN: "s", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "v", VAPID_PRIVATE_KEY: "p",
};
const state = (env: Record<string, string | undefined>, label: string, db = true) => goLiveChecks(env, db).find((c) => c.label.startsWith(label))?.state;

test("go-live: everything set → every required row ok", () => {
  const rows = goLiveChecks(ready, true);
  assert.equal(rows.filter((r) => r.state === "warn").length, 0, JSON.stringify(rows.filter((r) => r.state !== "ok")));
});
test("go-live: never shows a secret value", () => {
  const txt = JSON.stringify(goLiveChecks({ ...ready, BEAM_API_KEY: "sk_live_SECRET", BANK_ACCOUNT_KEY: "KEY_SECRET", CRON_SECRET: "CRON_SECRET_V" }, true));
  assert.ok(!/sk_live_SECRET|KEY_SECRET|CRON_SECRET_V/.test(txt));
});
test("go-live: payments", () => {
  assert.equal(state({ ...ready, PAYMENT_PROVIDER: undefined }, "รับเงิน"), "warn");
  assert.equal(state({ ...ready, BEAM_ENV: "playground" }, "รับเงิน"), "warn");
  assert.equal(state({ ...ready, BEAM_WEBHOOK_SECRET: "" }, "รับเงิน"), "warn");
  assert.match(goLiveChecks({ ...ready, PAYMENT_PROVIDER: "mock", ALLOW_MOCK_PAYMENTS: "true" }, true).find((c) => c.label === "รับเงิน")!.detail, /ห้ามใช้กับเว็บจริง/);
});
test("go-live: paying by transfer (the first phase) — ready once the account is set; no Beam keys needed", () => {
  const t = { ...ready, PAYMENT_PROVIDER: "transfer", BEAM_ENV: undefined, BEAM_MERCHANT_ID: undefined, BEAM_API_KEY: undefined, BEAM_WEBHOOK_SECRET: undefined };
  assert.equal(state(t, "รับเงิน"), "ok");
  assert.equal(goLiveChecks(t, true).filter((r) => r.state === "warn").length, 0);
  assert.equal(goLiveChecks(t, true, false).find((c) => c.label.startsWith("รับเงิน"))!.state, "warn");
  assert.match(goLiveChecks(t, false, false).find((c) => c.label.startsWith("รับเงิน"))!.detail, /bank_transfer/);
});
test("go-live: database, site, bank key, cron", () => {
  assert.equal(state(ready, "ฐานข้อมูล", false), "warn");
  assert.equal(state({ ...ready, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }, "ที่อยู่เว็บ"), "warn");
  assert.equal(state({ ...ready, BANK_ACCOUNT_KEY: undefined }, "เลขบัญชี"), "warn");
  assert.equal(state({ ...ready, CRON_SECRET: " " }, "งานตั้งเวลา"), "warn");
  assert.equal(state({ ...ready, VAPID_PRIVATE_KEY: undefined }, "แจ้งเตือนบนมือถือ"), "info");
});
