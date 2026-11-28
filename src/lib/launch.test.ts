// Launch + PDPA pieces that need no database: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { consentItem, intakeConsents, LEGAL, legalBundle, needsLegal, requiredLegal, signupDocs } from "./legal";
import { expiryReminderEmail, paymentSuccessEmail, reminderDue } from "./emails/billing";
import { cleanPath, parseDsn } from "./monitoring";
import { isPaidStatus, membershipFrom, neverPaid, paidNow, PAID_STATUSES, type SubscriptionWithPackage } from "./subscription";
import { intakeHealthSchema } from "./validators";

test("legal bundle per role, and who must accept again", () => {
  assert.deepEqual(requiredLegal("client"), ["terms", "privacy"]);
  assert.deepEqual(requiredLegal("trainer"), ["terms", "privacy", "trainer"]);
  assert.equal(legalBundle("client"), `terms@${LEGAL.terms.version},privacy@${LEGAL.privacy.version}`);
  assert.equal(needsLegal({ role: "client", legal_accepted: null }), true, "never accepted");
  assert.equal(needsLegal({ role: "client", legal_accepted: legalBundle("client") }), false, "current versions");
  assert.equal(needsLegal({ role: "trainer", legal_accepted: legalBundle("client") }), true, "a trainer also needs the trainer agreement");
  assert.equal(needsLegal({ role: "client", legal_accepted: "terms@0.9,privacy@1.0" }), true, "an older version asks again");
  assert.equal(needsLegal({ role: "admin", legal_accepted: null }), false, "staff are not asked");
  assert.equal(intakeConsents(), `${consentItem("health")},${consentItem("disclaimer")}`);
  for (const d of Object.values(LEGAL)) assert.match(`${d.kind}@${d.version}`, /^(terms|privacy|trainer|health|disclaimer|refund)@[0-9A-Za-z.-]{1,20}$/, "matches the database format");
});

test("sign-up shows every document for the role; only the health consent is optional", () => {
  const client = signupDocs("client");
  assert.deepEqual(client.map((d) => d.kind).sort(), ["disclaimer", "health", "privacy", "refund", "terms"]);
  assert.deepEqual(client.filter((d) => !d.required).map((d) => d.kind), ["health"], "PDPA: health consent freely given, asked again at the intake");
  assert.deepEqual(signupDocs("trainer").map((d) => d.kind), ["terms", "privacy", "trainer"]);
  assert.ok(signupDocs("trainer").every((d) => d.required));
  for (const role of ["client", "trainer"]) for (const k of requiredLegal(role)) assert.ok(signupDocs(role).some((d) => d.kind === k && d.required), `${role} accepts ${k} at sign-up`);
});

test("expired packages still count as paid for history, never as running", () => {
  assert.deepEqual([...PAID_STATUSES], ["active", "expired"]);
  assert.equal(isPaidStatus("expired"), true);
  assert.equal(isPaidStatus("pending"), false);
  const now = Date.parse("2026-11-10T05:00:00Z");
  const pkg = { id: "p", name: "1 เดือน", tier: "standard", duration_months: 1 } as SubscriptionWithPackage["package"];
  const ended = { id: "s1", status: "expired", current_period_start: "2026-10-01T00:00:00Z", current_period_end: "2026-11-01T00:00:00Z", upgrade_of: null, renewal_nudged_at: null, package: pkg } as unknown as SubscriptionWithPackage;
  const m = membershipFrom([ended], now);
  assert.equal(m.current, null);
  assert.equal(m.expired, true, "the client sees แพ็กเกจหมดแล้ว and the renew offer");
  assert.equal(m.renewPackage?.name, "1 เดือน");
});

test("online coaching starts after buying a package: paid now or bought to start later", () => {
  const now = Date.parse("2026-11-10T05:00:00Z");
  const pkg = { id: "p", name: "1 เดือน", tier: "standard", duration_months: 1 } as SubscriptionWithPackage["package"];
  const sub = (status: string, start: string, end: string) => ({ id: start, status, current_period_start: start, current_period_end: end, upgrade_of: null, renewal_nudged_at: null, package: pkg }) as unknown as SubscriptionWithPackage;
  const none = membershipFrom([], now);
  assert.ok(!paidNow(none) && neverPaid(none), "joined with the code, nothing bought: choose a package first");
  const pending = membershipFrom([sub("pending", "2026-11-10T00:00:00Z", "2026-12-10T00:00:00Z")], now);
  assert.ok(!paidNow(pending) && neverPaid(pending), "a checkout not paid yet is not a package");
  const running = membershipFrom([sub("active", "2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z")], now);
  assert.ok(paidNow(running) && !neverPaid(running));
  const later = membershipFrom([sub("active", "2026-11-12T00:00:00Z", "2026-12-12T00:00:00Z")], now);
  assert.ok(paidNow(later), "bought to start in two days: the coach may prepare and send");
  const ended = membershipFrom([sub("expired", "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z")], now);
  assert.ok(!paidNow(ended) && !neverPaid(ended), "ran out: renew for anything new; what was sent stays");
});

test("intake: truthfulness and the health consent are two separate ticks", () => {
  const base = { parq: [false, false, false, false, false, false, false], condition_tags: [], conditions: "", medications: "", surgeries: "", pregnant: false, injuries: [], medical_files: [], emergency_name: "แม่", emergency_phone: "0812345678" };
  assert.equal(intakeHealthSchema.safeParse({ ...base, truthful: true, consent: true }).success, true);
  assert.equal(intakeHealthSchema.safeParse({ ...base, truthful: true, consent: false }).success, false, "no health consent, no save");
  assert.equal(intakeHealthSchema.safeParse({ ...base, consent: true }).success, false, "truthfulness must be ticked too");
});

test("reminder emails go out 7 days and 1 day before the end", () => {
  const now = Date.parse("2026-11-10T01:00:00Z"); // the 08:00 Bangkok cron
  const at = (days: number, hours = 0) => new Date(now + days * 86_400_000 + hours * 3_600_000).toISOString();
  assert.deepEqual(reminderDue(at(7), now), { kind: "expiry7", daysLeft: 7 });
  assert.deepEqual(reminderDue(at(6, 10), now), { kind: "expiry7", daysLeft: 7 });
  assert.deepEqual(reminderDue(at(3), now), { kind: "expiry7", daysLeft: 3 }, "a missed run still sends the 7-day one (once, by key)");
  assert.deepEqual(reminderDue(at(0, 20), now), { kind: "expiry1", daysLeft: 1 });
  assert.equal(reminderDue(at(8, 1), now), null);
  assert.equal(reminderDue(at(-1), now), null, "already ended");
  const e = expiryReminderEmail({ name: "", siteUrl: "https://fitpao.app/", packageName: "3 เดือน", periodEnd: at(1), daysLeft: 1 });
  assert.match(e.subject, /หมดพรุ่งนี้/);
  assert.match(e.html, /https:\/\/fitpao\.app\/client\/billing/);
  assert.match(e.text, /ไม่มีการตัดเงินอัตโนมัติ/);
});

test("payment email: receipt link, amounts, and names are escaped", () => {
  const e = paymentSuccessEmail({
    name: `<b>Max</b>`, siteUrl: "https://fitpao.app", paymentId: "abc", receiptNo: "RC2569-000001", packageName: "3 เดือน",
    amountSatang: 249000, paidAt: "2026-11-10T03:00:00Z", periodStart: "2026-11-10T03:00:00Z", periodEnd: "2027-02-10T03:00:00Z", upgrade: false,
  });
  assert.match(e.subject, /RC2569-000001/);
  assert.match(e.html, /https:\/\/fitpao\.app\/receipt\/abc/);
  assert.ok(!e.html.includes("<b>Max</b>") && e.html.includes("&lt;b&gt;Max&lt;/b&gt;"), "HTML in a name is escaped");
  assert.match(e.text, /2,490 บาท/);
});

test("error reports: DSN parsing and no tokens in paths", () => {
  assert.deepEqual(parseDsn("https://abc123@o42.ingest.sentry.io/777"), { key: "abc123", url: "https://o42.ingest.sentry.io/api/777/envelope/" });
  assert.equal(parseDsn("not a dsn"), null);
  assert.equal(parseDsn(undefined), null);
  assert.equal(cleanPath("/auth/confirm?code=secret&next=/x"), "/auth/confirm");
  assert.equal(cleanPath("/receipt/0f8f1c2e-1111-2222-3333-444455556666"), "/receipt/0f8f1c2e-1111-2222-3333-444455556666");
  assert.equal(cleanPath(`/x/${"a".repeat(50)}`), "/x/[token]");
});
