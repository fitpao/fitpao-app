// Supplements, athlete alerts and coach monitoring: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { adherence, adherenceRange, isRestricted, suppsFor, suppWarnings, type Supplement } from "./supps";
import { athleteAlerts, bpCat, refText, status, type LabResult } from "./athlete";
import { nextTitle, progressWeight, snapshot, type MonitorInput, type MonitorWorkout } from "./monitor";
import { addDays } from "./dates";
import type { Membership } from "./subscription";

const TODAY = "2026-11-12"; // Thursday

test("restricted substances are refused, ordinary supplements are not", () => {
  for (const s of ["Testosterone Cypionate", "anavar 10mg", "RAD-140", "hgh 2iu", "Clenbuterol", "BPC-157", "เทสโทสเตอโรน", "ยาขับปัสสาวะ", "T3 25mcg", "Ozempic", "SARMs stack"])
    assert.ok(isRestricted(s), s);
  for (const s of ["Creatine Monohydrate", "Whey Protein", "Collagen peptide", "Omega-3", "Vitamin D3", "Caffeine", "Electrolytes", "Magnesium", "Citrulline Malate"])
    assert.ok(!isRestricted(s), s);
  assert.ok(isRestricted("Whey Protein", "1 scoop", "stack with tren"), "checks dose and note too");
});

const supp = (o: Partial<Supplement>): Supplement => ({
  id: "s", trainer_id: "t", client_id: "c", name: "Creatine", dose: "5 g", timing: "meal", days: "daily", note: null,
  active: true, since: "2026-11-01", stopped_on: null, created_at: "", ...o,
});

test("supplements due by day type, in the order of the day", () => {
  const list = [supp({ id: "a", timing: "bed" }), supp({ id: "b", timing: "post", days: "training" }), supp({ id: "c", timing: "wake", days: "rest" }), supp({ id: "d", since: "2026-11-20" })];
  assert.deepEqual(suppsFor(list, TODAY, true).map((s) => s.id), ["b", "a"]);
  assert.deepEqual(suppsFor(list, TODAY, false).map((s) => s.id), ["c", "a"]);
});

test("adherence counts only due days, before the stop date", () => {
  const s = supp({ id: "a", days: "training" });
  const training = new Set([addDays(TODAY, -1), addDays(TODAY, -3), addDays(TODAY, -5), TODAY]);
  const logs = [{ supplement_id: "a", log_date: addDays(TODAY, -1) }, { supplement_id: "a", log_date: addDays(TODAY, -3) }, { supplement_id: "a", log_date: TODAY }];
  assert.deepEqual(adherence(s, logs, training, TODAY), { due: 3, taken: 2 });
  assert.deepEqual(adherence(s, logs, training, TODAY, true), { due: 4, taken: 3 });
  const stopped = supp({ id: "a", days: "daily", stopped_on: addDays(TODAY, -2) });
  assert.deepEqual(adherenceRange([stopped], logs, training, addDays(TODAY, -6), TODAY), { due: 4, taken: 1 });
});

test("supplement warnings follow the health history", () => {
  const h = { conditionTags: ["ความดันโลหิตสูง"], conditions: "", medications: "warfarin", parq: [false], allergies: ["dairy"], diet: "omni", pregnant: false };
  assert.equal(suppWarnings("Caffeine", h).length, 1);
  assert.equal(suppWarnings("Whey Protein", h).length, 1);
  assert.equal(suppWarnings("Fish Oil", h).length, 1);
  assert.equal(suppWarnings("Creatine", h).length, 0);
});

const lab = (o: Partial<LabResult>): LabResult => ({
  id: "l", client_id: "c", test_date: addDays(TODAY, -6), lab_name: null, note: null, file_path: null, created_at: "",
  hct: null, hb: null, tc: null, hdl: null, ldl: null, tg: null, alt: null, ast: null, ggt: null, cr: null, egfr: null, fbs: null, a1c: null, testo: null, e2: null, psa: null, ...o,
});

test("blood markers and blood pressure categories", () => {
  assert.deepEqual(status("hct", 54.1, "male"), { s: "high", tone: "red" });
  assert.deepEqual(status("hct", 51, "male"), { s: "high", tone: "yellow" });
  assert.deepEqual(status("hdl", 33, "male"), { s: "low", tone: "yellow" });
  assert.deepEqual(status("hct", 44, "female"), { s: "ok", tone: "green" });
  assert.equal(refText("tc", "male"), "< 200");
  assert.equal(refText("a1c", "male"), "< 5.7");
  assert.equal(bpCat(118, 76), "normal");
  assert.equal(bpCat(134, 85), "stage1");
  assert.equal(bpCat(142, 88), "stage2");
  assert.equal(bpCat(182, 100), "crisis");

  const al = athleteAlerts([lab({ hct: 54.1, hb: 18.1, hdl: 33, alt: 58 })], [{ measured_at: `${TODAY}T07:10:00+07:00`, sys: 138, dia: 88 }], "male", TODAY);
  assert.equal(al[0].tone, "red");
  assert.equal(al[0].key, "lab-blood");
  assert.ok(al.some((a) => a.key === "bp" && a.tone === "yellow"));
  assert.ok(athleteAlerts([], [], "male", TODAY).some((a) => a.key === "lab-none"));
  assert.ok(athleteAlerts([lab({ test_date: addDays(TODAY, -100), hct: 45 })], [], "male", TODAY).some((a) => a.key === "lab-due"));
});

test("copy-week progression and titles", () => {
  assert.equal(progressWeight(80, "plus"), 82.5);
  assert.equal(progressWeight(20, "plus"), 21);
  assert.equal(progressWeight(80, "deload"), 72.5);
  assert.equal(progressWeight(12, "deload"), 11);
  assert.equal(progressWeight(null, "plus"), null);
  assert.equal(nextTitle("Hypertrophy W1"), "Hypertrophy W2");
  assert.equal(nextTitle("Upper/Lower สัปดาห์ที่ 3"), "Upper/Lower สัปดาห์ที่ 4");
  assert.equal(nextTitle("Lean bulk"), "Lean bulk (ต่อ)");
});

const member = (o: Partial<Membership> = {}): Membership => ({
  current: { package: { tier: "standard" } } as Membership["current"], next: null, until: `${addDays(TODAY, 40)}T00:00:00Z`, daysLeft: 40,
  renewDue: false, expired: false, renewPackage: null, nudgedAt: null, ...o,
});
const wo = (d: number, o: Partial<MonitorWorkout> = {}): MonitorWorkout => ({
  id: `w${d}`, scheduled_date: addDays(TODAY, d), title: "Upper", is_rest_day: false, exercises: 5,
  checkin: d < 0 ? { completed_at: `${addDays(TODAY, d)}T19:00:00+07:00`, rating: 3, client_note: null } : null, ...o,
});
const input = (o: Partial<MonitorInput> = {}): MonitorInput => ({
  clientId: "c1", today: TODAY, startedAt: `${addDays(TODAY, -10)}T00:00:00Z`, member: member(),
  intake: { status: "approved", health_done_at: "x", goal: "fat_loss", sex: "male", age: 32, height_cm: 178, condition_tags: [], conditions: null, medications: null, pregnant: false, injuries: [], allergies: ["peanut"], allergy_other: null, diet: "omni", dislikes: null },
  workouts: [wo(-6), wo(-4), wo(-2), wo(0), wo(2), wo(5), wo(7)], lastPlanned: addDays(TODAY, 7),
  mealPlanToday: { target_calories: 2100 }, mealPlanSoon: false, mealPhotos7: 5, mealPhotosToReview: 0, pendingClipId: null, pendingClips: 0, unread: 0,
  body: [{ log_date: addDays(TODAY, -28), weight_kg: 80 }, { log_date: addDays(TODAY, -2), weight_kg: 78.6 }],
  lastReportAt: null, labs: [], bps: [], snoozed: new Set(), activity: [`${addDays(TODAY, -2)}T19:00:00+07:00`], athleteOn: true, ...o,
});

test("a client on plan is green; missed sessions and safety raise the level", () => {
  const ok = snapshot(input());
  assert.equal(ok.level, "green", JSON.stringify(ok.flags));
  assert.equal(ok.adherence.pct, 100);
  assert.equal(ok.weight?.onTrack, true);
  assert.deepEqual(ok.cautions, [{ tone: "red", text: "แพ้ถั่วลิสง" }]);

  const missed = snapshot(input({ workouts: [wo(-6), wo(-4, { checkin: null }), wo(-2, { checkin: null }), wo(7)] }));
  assert.equal(missed.level, "red");
  assert.equal(missed.missed7, 2);

  const ending = snapshot(input({ lastPlanned: addDays(TODAY, 2), workouts: [wo(-2), wo(2)] }));
  assert.ok(ending.flags.some((f) => f.kind === "next-week"));
  const snoozed = snapshot(input({ lastPlanned: addDays(TODAY, 2), workouts: [wo(-2), wo(2)], snoozed: new Set(["next-week"]) }));
  assert.ok(!snoozed.flags.some((f) => f.kind === "next-week") && snoozed.hidden.length === 1, "a handled to-do is hidden");

  const held = snapshot(input({ intake: { ...input().intake!, status: "clearance" }, snoozed: new Set(["clearance"]) }));
  assert.equal(held.level, "red");
  assert.ok(held.flags.some((f) => f.kind === "clearance" && !f.dismissible), "safety items cannot be hidden");
  assert.ok(!held.flags.some((f) => f.kind === "no-program"), "no program nag while held for clearance");

  // with the athlete switch turned off, an athlete package raises no lab alerts
  const athleteInput = input({ member: member({ current: { package: { tier: "athlete" } } as Membership["current"] }), labs: [lab({ hct: 54.1 })] });
  const switchedOff = snapshot({ ...athleteInput, athleteOn: false });
  assert.ok(!switchedOff.athlete && !switchedOff.flags.some((f) => f.kind.startsWith("athlete-")), "athlete alerts stay hidden while switched off");
  const athlete = snapshot(athleteInput);
  assert.ok(athlete.flags.some((f) => f.kind === "athlete-lab-blood" && f.tone === "red"));
  assert.equal(athlete.level, "red");

  const off = snapshot(input({ body: [{ log_date: addDays(TODAY, -28), weight_kg: 78 }, { log_date: addDays(TODAY, -2), weight_kg: 79.5 }] }));
  assert.ok(off.flags.some((f) => f.kind === "weight-off"));
});

// ---------------------------------------------------------------- athlete upgrade mid-package
import { paidFor, quoteUpgrade, upgradeOffer, upgradeTarget, UPGRADE_MIN_SATANG } from "./upgrade";
import { membershipFrom, type SubscriptionWithPackage } from "./subscription";
import type { Package } from "../types/db";

const PK = (id: string, months: number, price: number, tier: "standard" | "athlete"): Package => ({
  id, name: id, duration_months: months, price_satang: price, description: null, features: [], is_active: true, sort_order: 0, tier,
});
const PKGS = [PK("std1", 1, 290000, "standard"), PK("std3", 3, 790000, "standard"), PK("ath1", 1, 590000, "athlete"), PK("ath3", 3, 1590000, "athlete")];
const DAYMS = 86_400_000;
const NOW = Date.UTC(2026, 10, 6, 3);
const subOf = (pkg: Package, startDays: number, endDays: number, o: Partial<SubscriptionWithPackage> = {}): SubscriptionWithPackage => ({
  id: `s-${pkg.id}-${startDays}`, client_id: "c", package_id: pkg.id, status: "active",
  current_period_start: new Date(NOW + startDays * DAYMS).toISOString(), current_period_end: new Date(NOW + endDays * DAYMS).toISOString(),
  canceled_at: null, created_at: "", renewal_nudged_at: null, upgrade_of: null, package: pkg, ...o,
});

test("upgrade price is the prorated difference, never below the gateway minimum", () => {
  assert.equal(upgradeTarget(PKGS[1], PKGS)!.id, "ath3", "same length athlete package");
  const fresh = quoteUpgrade(subOf(PKGS[1], 0, 90), PKGS[3], NOW)!;
  assert.equal(fresh.amountSatang, 800000, "day one of 3 months = full difference ฿8,000");
  const half = quoteUpgrade(subOf(PKGS[1], -45, 45), PKGS[3], NOW)!;
  assert.equal(half.amountSatang, 400000, "half way = half the difference");
  assert.equal(half.daysLeft, 45);
  const monthly = quoteUpgrade(subOf(PKGS[0], -20, 10), PKGS[2], NOW)!;
  assert.equal(monthly.amountSatang, 100000, "10 of 30 days × ฿3,000");
  assert.ok(quoteUpgrade(subOf(PKGS[0], -29.6, 0.4), PKGS[2], NOW) === null, "under a day left: renew instead");
  const cheap = quoteUpgrade(subOf(PK("x", 1, 580000, "standard"), -29, 1.5), PKGS[2], NOW)!;
  assert.equal(cheap.amountSatang, UPGRADE_MIN_SATANG);
  assert.equal(quoteUpgrade(subOf(PKGS[2], -1, 29), PKGS[2], NOW), null, "already athlete");
  // priced from what was actually paid: a ฿5,900 promotion on the 3-month package
  assert.equal(quoteUpgrade(subOf(PKGS[1], 0, 90), PKGS[3], NOW, 590000)!.amountSatang, 1000000, "promo price → ฿10,000 difference");
  assert.equal(upgradeOffer(membershipFrom([subOf(PKGS[1], -45, 45)], NOW), PKGS, NOW, 590000)!.amountSatang, 500000);
  assert.equal(paidFor([{ subscription_id: "a", status: "failed", amount_satang: 1 }, { subscription_id: "a", status: "succeeded", amount_satang: 7 }], "a"), 7);
});

test("after paying, the upgrade is the current package and the end date does not move", () => {
  const base = subOf(PKGS[1], -45, 45);
  const before = membershipFrom([base], NOW);
  assert.ok(upgradeOffer(before, PKGS, NOW));
  const up = subOf(PKGS[3], 0, 45, { id: "up", upgrade_of: base.id });
  const after = membershipFrom([base, up], NOW + 1000);
  assert.equal(after.current?.package.tier, "athlete");
  assert.equal(after.daysLeft, before.daysLeft);
  assert.equal(upgradeOffer(after, PKGS, NOW + 1000), null, "no second upgrade");
  const ended = membershipFrom([base, up], NOW + 50 * DAYMS);
  assert.equal(ended.renewPackage?.id, "ath3", "renewal offers the athlete package");
});

test("admin overview: revenue by month in Thai time, succeeded only", async () => {
  const { monthKeys, revenueByMonth, compactBaht, monthLabel } = await import("./admin-stats");
  assert.deepEqual(monthKeys("2026-11-06", 3), ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(monthKeys("2026-02-10", 3), ["2025-12", "2026-01", "2026-02"]);
  const rows = [
    { amount_satang: 790000, fee_pct: 20, paid_at: "2026-10-31T18:30:00Z", status: "succeeded" }, // 1 Nov 01:30 in Bangkok
    { amount_satang: 290000, fee_pct: 10, paid_at: "2026-10-15T03:00:00Z", status: "succeeded" },
    { amount_satang: 290000, fee_pct: 20, paid_at: "2026-10-16T03:00:00Z", status: "refunded" },
    { amount_satang: 290000, fee_pct: null, paid_at: null, status: "pending" },
    { amount_satang: 100000, fee_pct: null, paid_at: "2026-10-20T03:00:00Z", status: "succeeded", trainer_id: null }, // no coach: platform keeps it
  ];
  const r = revenueByMonth(rows, monthKeys("2026-11-06", 2));
  assert.deepEqual(r[0], { month: "2026-10", gross: 390000, fee: 129000, coach: 261000, count: 2 });
  assert.deepEqual(r[1], { month: "2026-11", gross: 790000, fee: 158000, coach: 632000, count: 1 });
  assert.equal(compactBaht(1250000), "฿12.5k");
  assert.equal(monthLabel("2026-11"), "พ.ย. 69");
});
