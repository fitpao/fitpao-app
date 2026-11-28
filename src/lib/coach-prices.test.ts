// A coach's own online prices (README 6.31): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { coachPrice, onlineAskError, onlineAskStillOk, packagesClientSees, pricePackages, pricesFromForm, ONLINE_PRICE_MAX_TIMES } from "./coach-prices";
import { upgradeOffer } from "./upgrade";
import type { Package } from "@/types/db";

const pkg = (id: string, price: number, months = 1, tier: Package["tier"] = "standard"): Package =>
  ({ id, name: `แพ็ก ${id}`, duration_months: months, price_satang: price, description: null, features: [], is_active: true, sort_order: 0, tier });
const P1 = pkg("11111111-1111-4111-8111-111111111111", 290000);
const P3 = pkg("33333333-3333-4333-8333-333333333333", 790000, 3);
const A1 = pkg("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", 590000, 1, "athlete");
const pkgs = [P1, P3, A1];
const proof = { reason: "รับลูกค้าออนไลน์เดือนละ 4,000 มา 2 ปี", files: [{ name: "สลิปเดิม", path: "u/1.jpg" }] };

test("clients pay the coach's approved price, never below the package price", () => {
  assert.equal(coachPrice(P1, 350000), 350000);
  assert.equal(coachPrice(P1, undefined), 290000, "no coach price: the package price");
  assert.equal(coachPrice(P1, 250000), 290000, "the admin raised the package above the coach's price: the package price");
  assert.equal(coachPrice({ price_satang: 0 }, 50000), 0, "a free package stays free");
  const priced = pricePackages(pkgs, new Map([[P1.id, 350000]]));
  assert.equal(priced[0].price_satang, 350000);
  assert.equal(priced[0].standard_satang, 290000);
  assert.equal(priced[0].coach_price, true);
  assert.equal(priced[1].coach_price, false, "packages not asked for keep the standard price");
});

test("an online price request: above the standard price, under the cap, with proof", () => {
  const none = new Map<string, number>();
  const ask = { ...proof, prices: [{ package_id: P1.id, price: 350000 }, { package_id: P3.id, price: 950000 }] };
  assert.equal(onlineAskError(pkgs, none, ask), null);
  assert.match(onlineAskError(pkgs, none, { ...ask, prices: [{ package_id: P1.id, price: 280000 }] })!, /ต่ำกว่าราคากลาง/);
  assert.match(onlineAskError(pkgs, none, { ...ask, prices: [{ package_id: P1.id, price: P1.price_satang * ONLINE_PRICE_MAX_TIMES + 100 }] })!, /สูงสุด/);
  assert.match(onlineAskError(pkgs, none, { ...ask, prices: [] })!, /อย่างน้อย 1 แพ็กเกจ/);
  assert.match(onlineAskError(pkgs, none, { ...ask, prices: [{ package_id: "nope", price: 350000 }] })!, /ขอปรับราคาไม่ได้/);
  assert.match(onlineAskError(pkgs, none, { ...ask, prices: [{ package_id: P1.id, price: 350000 }, { package_id: P1.id, price: 360000 }] })!, /ขอปรับราคาไม่ได้/, "the same package twice");
  assert.match(onlineAskError(pkgs, new Map([[P1.id, 350000]]), { ...ask, prices: [{ package_id: P1.id, price: 350000 }] })!, /เท่าที่ใช้อยู่/);
  assert.match(onlineAskError(pkgs, none, { ...ask, files: [] })!, /หลักฐาน/, "proof is needed");
  assert.equal(onlineAskError(pkgs, none, { ...ask, files: [], link: "https://example.com/rates" }), null, "a link alone is proof");
  assert.match(onlineAskError(pkgs, none, { ...ask, reason: "แพง" })!, /เหตุผล/);
  // back to the standard price is allowed (a coach lowering to the floor)
  assert.equal(onlineAskError(pkgs, new Map([[P1.id, 350000]]), { ...ask, prices: [{ package_id: P1.id, price: 290000 }] }), null);
});

test("approval re-checks the floor: a package raised or closed meanwhile can't be approved", () => {
  const ask = { prices: [{ package_id: P1.id, price: 350000 }] };
  assert.equal(onlineAskStillOk(pkgs, ask), true);
  assert.equal(onlineAskStillOk([{ ...P1, price_satang: 390000 }], ask), false, "the standard price went above the ask");
  assert.equal(onlineAskStillOk([{ ...P1, is_active: false }], ask), false, "the package closed");
  assert.equal(onlineAskStillOk([], ask), false);
});

test("the form sends only the packages the coach changed", () => {
  const form = new Map<string, string>([[`price_${P1.id}`, "3,500"], [`price_${P3.id}`, "7900"], [`price_${A1.id}`, ""]]);
  assert.deepEqual(pricesFromForm(pkgs, new Map(), (k) => form.get(k) ?? null), [{ package_id: P1.id, price: 350000 }]);
  const bad = new Map<string, string>([[`price_${P1.id}`, "35.5"]]);
  assert.ok(Number.isNaN(pricesFromForm(pkgs, new Map(), (k) => bad.get(k) ?? null)[0].price), "not whole baht → refused by the checks");
});

test("the athlete upgrade uses the coach's athlete price", () => {
  const start = Date.parse("2026-11-01T00:00:00+07:00");
  const end = Date.parse("2026-12-01T00:00:00+07:00");
  const current = { id: "s1", client_id: "c", package_id: P1.id, status: "active", current_period_start: new Date(start).toISOString(), current_period_end: new Date(end).toISOString(), canceled_at: null, created_at: "", updated_at: "", upgrade_of: null, package: P1 };
  const member = { current, next: null, expired: false, until: current.current_period_end, daysLeft: 15, renewDue: false, renewPackage: P1 } as unknown as Parameters<typeof upgradeOffer>[0];
  const mid = start + 15 * 86_400_000;
  const std = upgradeOffer(member, pkgs, mid, 290000)!;
  const coach = upgradeOffer(member, pricePackages(pkgs, new Map([[A1.id, 690000]])), mid, 290000)!;
  assert.ok(coach.amountSatang > std.amountSatang, `${coach.amountSatang} > ${std.amountSatang}`);
});

test("clients see one price: the approved one, never the standard price beside it (README 6.33)", () => {
  const seen = packagesClientSees(pkgs, new Map([[P1.id, 350000]]));
  assert.equal(seen[0].price_satang, 350000, "the coach's price is the price");
  for (const p of seen) {
    assert.ok(!("standard_satang" in p) && !("coach_price" in p), "nothing else goes to the page");
    assert.ok(!JSON.stringify(p).includes("290000"), "the standard price is nowhere in what the client gets");
  }
  assert.equal(seen[1].price_satang, P3.price_satang, "a package the coach didn't change keeps its one price");
});
