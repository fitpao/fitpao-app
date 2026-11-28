// Trainer approval, per-trainer terms and redirect safety (no database needed): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { RANKS, standingFrom, type TrainerTerms } from "./rank";
import { safePath } from "./safe-path";
import { trainerApplicationSchema, trainerTermsSchema, programPayloadSchema } from "./validators";

const terms = (t: Partial<TrainerTerms>): TrainerTerms => ({ fee_pct: null, hold_days: null, rank: null, rank_mode: "floor", until: null, ...t });

test("special terms: fee, hold and rank (minimum or fixed), with an end date", () => {
  const plain = standingFrom("silver", null, "2026-11-06");
  assert.deepEqual([plain.rank, plain.feePct, plain.holdDays, plain.terms], ["silver", RANKS.silver.feePct, RANKS.silver.holdDays, null]);

  const fee = standingFrom("bronze", terms({ fee_pct: 12 }), "2026-11-06");
  assert.deepEqual([fee.rank, fee.feePct, fee.holdDays], ["bronze", 12, RANKS.bronze.holdDays], "fee only: rank and hold stay");

  const floor = standingFrom("silver", terms({ rank: "gold" }), "2026-11-06");
  assert.deepEqual([floor.rank, floor.earned, floor.feePct], ["gold", "silver", RANKS.gold.feePct], "floor lifts a lower rank");
  assert.equal(standingFrom("platinum", terms({ rank: "gold" }), "2026-11-06").rank, "platinum", "floor never pulls a coach down");
  assert.equal(standingFrom("platinum", terms({ rank: "silver", rank_mode: "fixed" }), "2026-11-06").rank, "silver", "fixed pins the rank");

  const expired = standingFrom("bronze", terms({ fee_pct: 5, until: "2026-11-05" }), "2026-11-06");
  assert.deepEqual([expired.feePct, expired.terms], [RANKS.bronze.feePct, null], "terms stop after the end date");
  assert.equal(standingFrom("bronze", terms({ fee_pct: 5, until: "2026-11-06" }), "2026-11-06").feePct, 5, "the end date itself still counts");

  assert.equal(standingFrom("bronze", terms({ fee_pct: 0, hold_days: 0 }), "2026-11-06").feePct, 0, "0% is a real value, not blank");
  assert.equal(standingFrom("bronze", terms({ fee_pct: 0, hold_days: 0 }), "2026-11-06").holdDays, 0);
  assert.equal(standingFrom("bronze", terms({ fee_pct: 90 as number }), "2026-11-06").feePct, RANKS.bronze.feePct, "out-of-range values are ignored");
  assert.equal(standingFrom("bronze", terms({ fee_pct: "12.5" as unknown as number }), "2026-11-06").feePct, 12.5, "numeric strings from Postgres work");
});

test("redirect targets stay on this site", () => {
  for (const ok of ["/client", "/admin/users/1?x=2", "/trainer/clients/abc"]) assert.equal(safePath(ok), ok);
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil.com", "", "/x\nLocation: //evil.com", null, 42])
    assert.equal(safePath(bad), null, String(bad));
  assert.equal(safePath("/admin/payouts", "/admin"), "/admin/payouts");
  assert.equal(safePath("/admin", "/admin"), "/admin");
  assert.equal(safePath("/adminx/evil", "/admin"), null, "prefix must be a whole section");
  assert.equal(safePath("/client", "/admin"), null);
});

test("trainer application and terms forms", () => {
  const app = { certification: "ISSA CPT", experience_years: "4", specialties: "", social_url: "https://instagram.com/coach", about: "", phone: "081-234-5678" };
  assert.ok(trainerApplicationSchema.safeParse(app).success);
  assert.ok(!trainerApplicationSchema.safeParse({ ...app, social_url: "javascript:alert(1)" }).success, "only web links");
  assert.ok(trainerApplicationSchema.safeParse({ ...app, social_url: "" }).success, "link is optional");
  assert.ok(!trainerApplicationSchema.safeParse({ ...app, phone: "" }).success, "phone needed to call back");
  assert.ok(!trainerApplicationSchema.safeParse({ ...app, experience_years: "70" }).success);

  const t = { fee_pct: "", hold_days: "", rank: "", rank_mode: "floor", until: "", note: "" };
  assert.ok(!trainerTermsSchema.safeParse(t).success, "all blank is not a special term");
  const fee0 = trainerTermsSchema.safeParse({ ...t, fee_pct: "0" });
  assert.ok(fee0.success && fee0.data.fee_pct === 0 && fee0.data.hold_days === null, "0% fee kept; blanks become null");
  assert.ok(!trainerTermsSchema.safeParse({ ...t, fee_pct: "60" }).success, "fee capped at 50%");
  assert.ok(!trainerTermsSchema.safeParse({ ...t, fee_pct: "12.3" }).success, "fee in 0.5% steps");
  assert.ok(trainerTermsSchema.safeParse({ ...t, rank: "gold", rank_mode: "fixed", until: "2026-12-31" }).success);
  assert.ok(!trainerTermsSchema.safeParse({ ...t, rank: "diamond" }).success);
});

test("program payloads are bounded", () => {
  const ex = { name: "Squat", sets: 4, reps: "6", weight_kg: 100, rest_seconds: 120 };
  const base = { client_id: "00000000-0000-4000-8000-000000000000", title: "W1", period: "weekly", start_date: "2026-11-09", end_date: "2026-11-15" };
  assert.ok(programPayloadSchema.safeParse({ ...base, days: [{ date: "2026-11-09", title: "Legs", is_rest_day: false, exercises: [ex] }] }).success);
  assert.ok(!programPayloadSchema.safeParse({ ...base, days: [{ date: "2026-12-01", title: "Legs", is_rest_day: false, exercises: [ex] }] }).success, "day outside the program");
  assert.ok(!programPayloadSchema.safeParse({ ...base, days: [{ date: "2026-11-09", title: "Legs", is_rest_day: false, exercises: [{ ...ex, weight_kg: -5 }] }] }).success, "negative weight");
  assert.ok(!programPayloadSchema.safeParse({ ...base, days: [{ date: "2026-11-09", title: "Legs", is_rest_day: false, exercises: Array(31).fill(ex) }] }).success, "max 30 exercises a day");
});

test("drug and hormone check: brand names, slang, look-alike letters, invisible characters", async () => {
  const { isDrugName, isRestricted, planHasDrug, SUPP_LIBRARY } = await import("./supps");
  for (const bad of ["Test E 250 mg/wk IM", "Sustanon 250", "Deca", "Primo", "Proviron", "Winny", "Var", "Superdrol", "Retatrutide", "Tеstosterone", "Testos​terone", "ＴＥＳＴＯＳＴＥＲＯＮＥ", "Nandrolone decanoate", "ซัสตานอน", "Tren-A", "Semaglutide 0.25 mg"])
    assert.ok(isRestricted(bad), `supplement list refuses ${JSON.stringify(bad)}`);
  for (const s of SUPP_LIBRARY) assert.ok(!isRestricted(s.name, s.dose), `library item allowed: ${s.name}`);
  for (const ok of ["Vitamin D3 1,000 IU", "Omega-3 Fish Oil", "Magnesium Glycinate", "Ashwagandha", "Decaf coffee", "Primal greens"]) assert.ok(!isRestricted(ok), ok);
  // plans are checked for named drugs only, so ordinary training/nutrition words stay usable
  for (const ok of ["T3 accessory work", "1RM test day", "anabolic window", "ช่วยกระตุ้นฮอร์โมน", "Variation: close grip", "Decathlon prep"]) assert.ok(!isDrugName(ok), ok);
  assert.ok(isDrugName("Anavar 20 mg"));
  assert.ok(planHasDrug({ title: "Week 1", days: [{ title: "Push", exercises: [{ name: "Bench", notes: "ก่อนเล่น Test E" }] }] }));
  assert.ok(planHasDrug({ title: "Cut", days: [{ meals: [{ name: "Pre-workout", description: "Clen 40mcg" }] }] }));
  assert.ok(!planHasDrug({ title: "Cut", notes: "เน้นโปรตีน", days: [{ title: "Legs", exercises: [{ name: "Squat", notes: "test 1RM" }], meals: [{ name: "ข้าวอกไก่" }] }] }));
});

test("approval email: links, invite code and safe HTML", async () => {
  const { trainerApprovedEmail } = await import("./emails/trainer-approved");
  const m = trainerApprovedEmail({ name: "โค้ชฝน <script>x</script>", inviteCode: "H3JK8L", siteUrl: "https://fitpao.example/" });
  assert.match(m.subject, /ได้รับอนุมัติ/);
  assert.match(m.subject, /ฟิตเป้า/, "brand name in the subject");
  assert.ok(m.html.includes('src="https://fitpao.example/brand/logo-email.png"') && m.html.includes('alt="ฟิตเป้า (fitpao)"'), "PNG logo from the site, with alt text");
  assert.ok(!/FitCoach/.test(m.html + m.text + m.subject), "old name is gone");
  assert.ok(m.text.includes("https://fitpao.example/login"), "login link without a double slash");
  assert.ok(m.text.includes("https://fitpao.example/register?code=H3JK8L"), "invite link in the text version");
  assert.ok(m.html.includes("register?code=H3JK8L") && m.html.includes("H3JK8L"));
  assert.ok(!m.html.includes("<script>") && m.html.includes("&lt;script&gt;"), "name is escaped in HTML");
  const noCode = trainerApprovedEmail({ name: "", inviteCode: null, siteUrl: "https://x.example" });
  assert.ok(!noCode.text.includes("register?code") && noCode.text.includes("สวัสดีคุณโค้ช"));
});
