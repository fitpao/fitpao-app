// ตารางปรับราคา: one row per pack, every pack priced on its own (README 6.37): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bahtField, effectivePlans, onlineRows, onsiteNow, onsiteRows, sheetChanges, suggestFrom, touched } from "./price-sheet";
import { defaultPricing, onsiteFloor, packPrice, planPrice, priceAskStillOk } from "./pricing";
import { quote, quoteMonthly } from "./onsite";
import type { Package } from "@/types/db";

const cfg = defaultPricing();
const pkg = (id: string, price: number, months = 1, tier: Package["tier"] = "standard"): Package =>
  ({ id, name: `แพ็ก ${months} เดือน`, duration_months: months, price_satang: price, description: null, features: [], is_active: true, sort_order: 0, tier });
const P1 = pkg("11111111-1111-4111-8111-111111111111", 290000), P3 = pkg("33333333-3333-4333-8333-333333333333", 790000, 3), A1 = pkg("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", 590000, 1, "athlete");

test("the rows, sorted by pack: online packages, then the gym by the session, then monthly plans", () => {
  const on = onlineRows([A1, P3, P1], new Map([[P1.id, 350000]]), new Map([[P3.id, 900000]]));
  assert.deepEqual(on.map((r) => r.key), [`o:${P1.id}`, `o:${P3.id}`, `o:${A1.id}`], "general packages by length, athlete last");
  assert.equal(on[0].current, 350000);
  assert.equal(on[0].source, "approved");
  assert.equal(on[1].pending, 900000, "a price waiting for the admin");
  const now = onsiteNow(cfg, "silver", null, new Map([["p10", { price: 1100000, source: "admin" as const }]]), false);
  const rows = onsiteRows(cfg, "silver", now, false);
  assert.deepEqual(rows.map((r) => r.key), ["trial", "rate", "p10", "p20", "m1", "m3"], "Silver: up to 20 sessions and 3 months");
  const p10 = rows.find((r) => r.key === "p10")!, p20 = rows.find((r) => r.key === "p20")!;
  assert.equal(p10.current, 1100000, "the approved price for 10 sessions");
  assert.equal(p10.source, "approved");
  assert.equal(p20.current, packPrice(cfg.session.standard.silver.rate, cfg.session.standard.silver.trial, 20, cfg), "20 sessions: from the session price");
  assert.equal(p20.standard, onsiteFloor(cfg, "silver", "p20"));
  assert.equal(rows.find((r) => r.key === "m3")!.current, planPrice(cfg.monthly.standard.silver, cfg.monthly.plans[1]));
  const gold = onsiteRows(cfg, "gold", onsiteNow(cfg, "gold", null, new Map(), true), true);
  assert.ok(gold.some((r) => r.key === "p30") && gold.some((r) => r.key === "m6") && gold.every((r) => r.ownNow), "Gold: up to 30 and 6 months, set on their own");
  // Gold with a special price from the admin: the session price stays the admin's; the packs are still theirs to set
  const special = onsiteRows(cfg, "gold", onsiteNow(cfg, "gold", { admin_rate: 200000, admin_trial: 100000 }, new Map(), true), true);
  const sRate = special.find((r) => r.key === "rate")!;
  assert.ok(sRate.locked && special.find((r) => r.key === "trial")!.locked && !special.find((r) => r.key === "p10")!.locked);
  assert.equal(sRate.current, 200000);
  const asked = new Map<string, number | null>([["rate", 250000], ["p10", 2000000]]);
  assert.deepEqual(sheetChanges(special, asked).changes.map((c) => c.row.key), ["p10"], "a locked row is left out");
  assert.deepEqual([...touched(special, new Map([["rate", 250000]]))], [], "…and touches nothing");
});

test("what changed, and what's wrong with it", () => {
  const rows = onsiteRows(cfg, "silver", onsiteNow(cfg, "silver", null, new Map(), false), false, { p20: 2000000 });
  const p10 = rows.find((r) => r.key === "p10")!;
  const ask = (pairs: [string, number | null][]) => new Map<string, number | null>([...rows.map((r): [string, number | null] => [r.key, r.pending ?? r.current]), ...pairs]);
  const ok = sheetChanges(rows, ask([["p10", p10.standard + 100000]]));
  assert.equal(ok.error, null);
  assert.deepEqual(ok.changes.map((c) => c.row.key), ["p10", "p20"], "the waiting row stays in (it comes back prefilled)");
  assert.deepEqual([...touched(rows, ask([["p10", p10.standard + 100000]]))], ["onsite"]);
  assert.equal(touched(rows, ask([])).size, 0, "nothing typed: nothing touched");
  assert.match(sheetChanges(rows, ask([["p10", p10.standard - 100]])).error!, /แพ็ก 10 ครั้ง: ต่ำกว่าราคากลาง/);
  assert.match(sheetChanges(rows, ask([["p10", p10.cap + 100]])).error!, /สูงสุด/);
  assert.match(sheetChanges(rows, ask([["p10", NaN]])).error!, /ตัวเลข/);
  const rate = rows.find((r) => r.key === "rate")!;
  assert.match(sheetChanges(rows, ask([["trial", rate.current + 100]])).error!, /ทดลองต้องไม่เกิน/);
  assert.equal(bahtField("12,000"), 1200000);
  assert.equal(bahtField(""), null);
  assert.ok(Number.isNaN(bahtField("12.5") as number));
});

test("approval re-checks only what was asked, against today's standard prices", () => {
  const std = cfg.session.standard.silver;
  const p10 = onsiteFloor(cfg, "silver", "p10");
  assert.equal(priceAskStillOk(cfg, "silver", { rate: std.rate - 100, trial: std.trial, plans: { p10: p10 + 100 }, fields: ["p10"] }), true, "a request for one pack isn't held back by the session price");
  assert.equal(priceAskStillOk(cfg, "silver", { rate: std.rate, trial: std.trial, plans: { p10: p10 - 100 }, fields: ["p10"] }), false);
  assert.equal(priceAskStillOk(cfg, "silver", { rate: std.rate, trial: std.trial, plans: { x1: 100000 }, fields: ["x1"] }), false, "not a pack key");
  assert.equal(priceAskStillOk(cfg, "silver", { rate: std.rate - 100, trial: std.trial }), false, "an older request (no fields): the session price is checked");
});

test("clients pay the trainer's price for a pack (own prices only while the rank allows it)", () => {
  const plans = new Map([["p10", { price: 1250000, source: "admin" as const }], ["m3", { price: 3300000, source: "own" as const }]]);
  assert.deepEqual([...effectivePlans(plans, false)], [["p10", 1250000]], "own prices need the rank");
  assert.equal(effectivePlans(plans, true).get("m3"), 3300000);
  const eff = effectivePlans(plans, true);
  assert.equal(quote(cfg, "gold", null, null, 10, true, 0, 0, eff).price, 1250000);
  assert.equal(quote(cfg, "gold", null, null, 20, true, 0, 0, eff).price, packPrice(cfg.session.standard.gold.rate, cfg.session.standard.gold.trial, 20, cfg), "a pack without its own price");
  assert.equal(quoteMonthly(cfg, "gold", null, null, 3, 349000, eff.get("m3"))!.price, 3300000);
  assert.equal(quoteMonthly(cfg, "gold", null, null, 3, 349000, eff.get("m3"))!.total, 3300000 + 349000, "the gym's membership on top (README 6.39)");
});

test("ตัวช่วยคำนวณ: one session ฿3,000 → 20 sessions; one month ฿10,000 → 3 and 6 months (README 6.38)", () => {
  const gold = onsiteRows(cfg, "gold", onsiteNow(cfg, "gold", null, new Map([["p10", { price: 3300000, source: "admin" as const }]]), false), false);
  const at = (k: string) => gold.find((r) => r.key === k)!;
  assert.equal(at("rate").calc, undefined, "one session is the base");
  assert.equal(suggestFrom(at("p10"), 300000), 2850000, "10 × ฿3,000 less 5% = ฿28,500");
  assert.equal(suggestFrom(at("p20"), 300000), 5400000, "20 × ฿3,000 less 10% = ฿54,000");
  assert.equal(suggestFrom(at("p30"), 300000), 7920000, "30 × ฿3,000 less 12% = ฿79,200");
  assert.equal(at("p20").calc!.hint, "1 ครั้ง × 20 ลด 10%");
  assert.ok(at("p20").follows && !at("p10").follows, "a pack with its own price isn't filled by itself");
  assert.equal(suggestFrom(at("trial"), 300000), 150000, "the trial: half, like the standard prices");
  assert.equal(at("trial").calc!.auto, false, "…suggested, never filled by itself");
  assert.equal(at("m1").calc, undefined, "the first month is the base");
  assert.equal(suggestFrom(at("m3"), 1000000), 2850000, "3 months of ฿10,000 less 5% = ฿28,500");
  assert.equal(suggestFrom(at("m6"), 1000000), 5400000, "6 months less 10% = ฿54,000");
  assert.equal(suggestFrom(at("p20"), 333300), 5999000, "to 10 baht (฿59,994 → ฿59,990)");
  assert.equal(suggestFrom(at("p20"), 1000), at("p20").floor, "never below the row's floor");
  assert.equal(suggestFrom(at("p20"), 99900000), at("p20").cap, "nor above its cap");
  // online: longer packages from the shortest of the same tier, with the standard prices' % off
  const on = onlineRows([P1, P3, A1], new Map(), undefined);
  const p3 = on.find((r) => r.key === `o:${P3.id}`)!;
  assert.equal(p3.calc!.base, `o:${P1.id}`);
  assert.equal(suggestFrom(p3, 350000), Math.round((350000 * 790000) / 290000 / 1000) * 1000, "฿3,500 a month → 3 months, like ฿2,900 → ฿7,900");
  assert.equal(p3.calc!.hint, "1 เดือน × 3 ลด 9% เท่าราคากลาง");
  assert.equal(on.find((r) => r.key === `o:${A1.id}`)!.calc, undefined, "the athlete tier has its own base");
});
