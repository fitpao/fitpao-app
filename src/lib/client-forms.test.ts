// trainer forms filled in the app (README 6.67): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { answeredShare, asksClientSign, IN_APP_FORMS, inAppForm, parseAnswers, signOnly, slots, trainerPart, trainerSigns } from "./client-forms";

test("which forms go to the app, and which ask the client to sign", () => {
  assert.equal(inAppForm("letter"), null, "a letter to a doctor stays on paper");
  assert.ok(IN_APP_FORMS.length >= 10);
  assert.equal(asksClientSign(inAppForm("consent")!), true);
  assert.equal(asksClientSign(inAppForm("log")!), false);
});

test("only the form's own blanks and options are kept", () => {
  const f = inAppForm("health")!;
  const keys = slots(f).map((s) => s.key);
  const yesno = keys.find((k) => k.split(".").length === 3)!;
  const check = slots(f).find((s) => s.kind === "multi")!;
  const sent: Record<string, string[]> = {
    "a:0.1": ["  สมชาย ใจดี  "],
    [`a:${yesno}`]: ["ใช่"],
    [`a:${check.key}`]: [(check as { options: string[] }).options[0], "<b>อื่น</b>"],
    "a:9.9": ["not a blank of this form"],
    "a:0.2": [""],
  };
  const a = parseAnswers(f, (n) => sent[n] ?? []);
  assert.equal(a["0.1"], "สมชาย ใจดี");
  assert.equal(a[yesno], "ใช่");
  assert.deepEqual(a[check.key], [(check as { options: string[] }).options[0]], "unknown options dropped");
  assert.equal(a["9.9"], undefined);
  assert.equal(a["0.2"], undefined, "blank left out");
  assert.equal(parseAnswers(f, (n) => (n === `a:${yesno}` ? ["maybe"] : []))[yesno], undefined);
  assert.ok(answeredShare(f, a) > 0 && answeredShare(f, a) < 100);
});

test("tables: fixed first columns aren't blanks", () => {
  const f = inAppForm("progress")!;
  const ks = slots(f).map((s) => s.key);
  assert.ok(!ks.some((k) => /^0\.1\.\d+\.0$/.test(k)));
  assert.ok(ks.includes("0.1.0.1"));
  const long = parseAnswers(f, (n) => (n === "a:0.1.0.1" ? ["x".repeat(500)] : []));
  assert.equal((long["0.1.0.1"] as string).length, 200);
});

test("who fills what (README 6.72): the trainer's part before sending, the client's after, a doctor's on paper", () => {
  const consent = inAppForm("consent")!, agreement = inAppForm("agreement")!, referral = inAppForm("referral")!, medical = inAppForm("medical")!, intake = inAppForm("intake")!, health = inAppForm("health")!;
  assert.equal(trainerSigns(consent), true, "consent has a trainer's line");
  assert.equal(trainerSigns(intake), false);
  assert.equal(trainerPart(intake), false, "intake: the client fills everything");
  assert.equal(trainerPart(agreement), true);
  assert.ok(slots(agreement, "trainer").some((s) => s.key.startsWith("0.2.")), "the package table is the trainer's");
  assert.equal(signOnly(referral), true, "a referral: the trainer writes it, the client only signs");
  assert.equal(signOnly(intake), false);
  assert.equal(signOnly(consent), true, "consent: their name is filled in, they read and sign");
  assert.ok(slots(health, "trainer").length > 0 && slots(health, "client").length > 0, "health: both");
  assert.equal(slots(medical).some((s) => s.key.startsWith("1.")), false, "the doctor's section isn't asked in the app");
  assert.ok(slots(medical, "other").length > 0);
  // the client can't write into the trainer's blanks, the trainer can't write into the client's
  const tKey = slots(agreement, "trainer")[0].key, cKey = slots(agreement, "client")[0].key;
  const sent: Record<string, string[]> = { [`a:${tKey}`]: ["10 ครั้ง"], [`a:${cKey}`]: ["สมชาย"] };
  assert.deepEqual(Object.keys(parseAnswers(agreement, (n) => sent[n] ?? [], "client")), [cKey]);
  assert.deepEqual(Object.keys(parseAnswers(agreement, (n) => sent[n] ?? [], "trainer")), [tKey]);
});
