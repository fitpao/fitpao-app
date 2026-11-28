// Pricing set at /admin/pricing (platform_pricing): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultPricing, packPrice, parsePricing, priceAskError, priceAskStillOk, priceFloor, rankTable, sessionPrice } from "./pricing";
import { parsePriceFiles } from "./coach";
import { RANKS, RANK_ORDER, standingFrom, type TrainerTerms } from "./rank";

test("defaults are what the app ran on before the pricing page", () => {
  const t = rankTable(defaultPricing(), "online");
  for (const r of RANK_ORDER) assert.deepEqual(t[r], { feePct: RANKS[r].feePct, holdDays: RANKS[r].holdDays }, r);
  assert.deepEqual(parsePricing({}), defaultPricing(), "an empty row means the defaults");
  assert.deepEqual(parsePricing(null), defaultPricing());
  assert.deepEqual(parsePricing("junk"), defaultPricing());
  assert.deepEqual(parsePricing([1, 2]), defaultPricing());
});

test("a stored row is read safely: out-of-range and wrong types fall back, partial rows keep the rest", () => {
  const p = parsePricing({
    fee: { online: { bronze: 18, silver: "15", gold: 99, platinum: -1 }, onsite: { gold: 12.5 } },
    hold: { online: { bronze: 2.5, silver: 31, gold: 0 } },
    session: { standard: { bronze: { rate: 80000, trial: 90000 } }, ownFrom: "admin", rateMin: 50000, rateMax: 40000, pack10: 8, pack20: 3 },
    gym: { feePct: 12, holdDays: 5, passMin: 5000, passMax: 1000 },
  });
  assert.equal(p.fee.online.bronze, 18);
  assert.equal(p.fee.online.silver, 15, "numbers typed into a form arrive as strings");
  assert.equal(p.fee.online.gold, 14, "over 50% is refused");
  assert.equal(p.fee.online.platinum, 10, "negative is refused");
  assert.equal(p.fee.onsite.gold, 12.5, "half percents are fine");
  assert.equal(p.fee.onsite.bronze, 20, "parts not stored keep the default");
  assert.equal(p.hold.online.bronze, 7, "hold days are whole days");
  assert.equal(p.hold.online.silver, 5, "over 30 days is refused");
  assert.equal(p.hold.online.gold, 0, "0 = withdraw straight away");
  assert.deepEqual(p.session.standard.bronze, { rate: 80000, trial: 80000 }, "a trial is never dearer than a session");
  assert.equal(p.session.ownFrom, "gold", "unknown rank names are refused");
  assert.equal(p.session.rateMax, 50000, "max is never below min");
  assert.deepEqual(p.session.packs.slice(0, 3).map((x) => x.off), [0, 8, 8], "an old config: 20 sessions never get less off than 10");
  assert.deepEqual(p.session.packs.map((x) => x.sessions), [1, 10, 20, 30, 40, 50], "…and the new sizes join it");
  assert.equal(p.gym.passMax, 5000);
  assert.equal(p.gym.feePct, 12);
  assert.equal(p.gym.holdDays, 5);
});

test("the fee a payment locks follows the admin's table, and special terms still win", () => {
  const table = rankTable(parsePricing({ fee: { online: { silver: 15 } }, hold: { online: { silver: 4 } } }), "online");
  const terms = (o: Partial<TrainerTerms>): TrainerTerms => ({ fee_pct: null, hold_days: null, rank: null, rank_mode: "floor", until: null, ...o });
  assert.deepEqual(
    (({ feePct, holdDays }) => ({ feePct, holdDays }))(standingFrom("silver", null, "2026-11-13", table)),
    { feePct: 15, holdDays: 4 },
  );
  assert.equal(standingFrom("silver", null, "2026-11-13").feePct, 17, "without a table: the starting values");
  assert.equal(standingFrom("silver", terms({ fee_pct: 9 }), "2026-11-13", table).feePct, 9, "a special fee beats the table");
  assert.equal(standingFrom("silver", terms({ hold_days: 1 }), "2026-11-13", table).holdDays, 1);
  assert.equal(standingFrom("silver", terms({ fee_pct: 9, until: "2026-11-01" }), "2026-11-13", table).feePct, 15, "expired terms fall back to the table");
});

test("session prices: standard below the line, own from it up, admin special above all", () => {
  const cfg = defaultPricing();
  const own = { rate: 200000, trial: 50000 };
  assert.deepEqual(sessionPrice(cfg, "silver", own), { ...cfg.session.standard.silver, source: "standard" }, "Silver can't set a price");
  assert.deepEqual(sessionPrice(cfg, "gold", own), { ...own, source: "own" });
  assert.deepEqual(sessionPrice(cfg, "gold", null), { ...cfg.session.standard.gold, source: "standard" }, "no price set yet");
  assert.deepEqual(sessionPrice(cfg, "bronze", own, { rate: 100000, trial: 0 }), { rate: 100000, trial: 0, source: "admin" });
  const none = parsePricing({ session: { ownFrom: "none" } });
  assert.equal(sessionPrice(none, "platinum", own).source, "standard", "\"none\" puts everyone on the standard price");
  const all = parsePricing({ session: { ownFrom: "bronze" } });
  assert.equal(sessionPrice(all, "bronze", own).source, "own");
});

test("packs: trial for one, the admin's discount for 10 and 20, rounded to whole baht", () => {
  const cfg = defaultPricing();
  assert.equal(packPrice(90000, 45000, 1, cfg), 45000);
  assert.equal(packPrice(90000, 45000, 10, cfg), 855000, "5% off 10 × ฿900");
  assert.equal(packPrice(90000, 45000, 20, cfg), 1620000, "10% off 20 × ฿900");
  assert.equal(packPrice(95050, 0, 10, cfg) % 100, 0, "never a price in satang");
  assert.equal(packPrice(90000, 45000, 5, cfg), 450000, "below 10 no discount");
});

test("fee changes: cuts start today, rises need 30 days' notice, a dated change applies on its day", async () => {
  const { applyFeeEdit, effectivePricing, pricingDiff, toStored, upcomingTable } = await import("./pricing");
  const today = "2026-11-13";
  const cfg = defaultPricing();
  const online = (o: Partial<Record<"bronze" | "silver" | "gold" | "platinum", number>>, h: Partial<Record<"bronze" | "silver" | "gold" | "platinum", number>> = {}) =>
    ({ fee: { ...cfg.fee.online, ...o }, hold: { ...cfg.hold.online, ...h } });

  const cut = applyFeeEdit(cfg, "online", online({ silver: 15 }), today, today, true);
  assert.ok("cfg" in cut && cut.when === "now" && cut.cfg.fee.online.silver === 15 && cut.cfg.next === null, "a cut starts today");

  const rise = applyFeeEdit(cfg, "online", online({ silver: 18 }), today, today, true);
  assert.ok("error" in rise && /30 วัน/.test(rise.error) && /2026-12-13/.test(rise.error), "a rise today is refused, with the first allowed day");
  const holdRise = applyFeeEdit(cfg, "online", online({}, { gold: 5 }), "2026-12-01", today, true);
  assert.ok("error" in holdRise, "a longer hold is a rise too, and 18 days is not enough notice");

  const later = applyFeeEdit(cfg, "online", online({ silver: 18 }), "2026-12-13", today, true);
  assert.ok("cfg" in later && later.when === "later");
  if (!("cfg" in later)) return;
  assert.equal(later.cfg.fee.online.silver, 17, "today's fee is unchanged until the day");
  assert.equal(effectivePricing(later.cfg, "2026-12-12").fee.online.silver, 17);
  assert.equal(effectivePricing(later.cfg, "2026-12-13").fee.online.silver, 18, "from the day: the new fee");
  assert.equal(effectivePricing(later.cfg, "2026-12-13").next, null);
  assert.equal(upcomingTable(later.cfg)?.table.silver.feePct, 18, "trainers can be told ahead");

  const round = parsePricing(toStored(later.cfg));
  assert.deepEqual(round, later.cfg, "what is stored reads back the same");
  const diff = pricingDiff(cfg, later.cfg);
  assert.deepEqual(diff["next.fee.online.silver"], [null, 18], "the audit names what changed");
  assert.deepEqual(diff["next.from"], [null, "2026-12-13"]);
  assert.equal(Object.keys(diff).some((k) => k.startsWith("fee.")), false, "today's values are untouched");
  assert.deepEqual(pricingDiff(cfg, cut.cfg), { "fee.online.silver": [17, 15] });

  const both = applyFeeEdit(later.cfg, "online", online({ silver: 18, platinum: 8 }), today, today, true);
  assert.ok("error" in both, "a form that still holds the pending rise can't start today");
  const cutOnly = applyFeeEdit(later.cfg, "online", online({ platinum: 8 }), today, today, true);
  assert.ok("cfg" in cutOnly && cutOnly.cfg.fee.online.platinum === 8 && cutOnly.cfg.next === null,
    "the form replaces its whole part: Silver back at 17 withdraws the pending rise");
  // a cut on another part today keeps the pending rise, and carries into it
  const gymCut = applyFeeEdit(later.cfg, "gym", { gymFeePct: 12, gymHoldDays: 3 }, today, today, true);
  assert.ok("cfg" in gymCut && gymCut.cfg.gym.feePct === 12 && gymCut.cfg.next?.fee.online.silver === 18 && gymCut.cfg.next?.gymFeePct === 12 && gymCut.cfg.next.from === "2026-12-13");

  const undo = applyFeeEdit(later.cfg, "online", online({}), "2026-12-13", today, true);
  assert.ok("cfg" in undo && undo.cfg.next === null && undo.when === "same", "setting it back clears the pending change");

  const notLive = applyFeeEdit(cfg, "onsite", { fee: { ...cfg.fee.onsite, bronze: 25 }, hold: cfg.hold.onsite }, today, today, false);
  assert.ok("cfg" in notLive && notLive.cfg.fee.onsite.bronze === 25, "a channel nobody pays on yet changes straight away");
  const gym = applyFeeEdit(cfg, "gym", { gymFeePct: 18, gymHoldDays: 3 }, today, today, true);
  assert.ok("error" in gym, "the gym fee follows the same rule once gyms are live");
});

test("a trainer asks for a higher price: never below the standard price of the rank (README 6.30)", () => {
  const cfg = defaultPricing();
  const f = priceFloor(cfg, "silver");
  assert.equal(f.rate, cfg.session.standard.silver.rate);
  const now = { rate: f.rate, trial: f.trial };
  const file = [{ name: "ตารางราคาเดิม", path: "u1/1.jpg" }];
  const ask = { rate: f.rate + 20000, trial: f.trial, reason: "สอนที่ยิมเดิมราคานี้มา 3 ปี", files: file };
  assert.equal(priceAskError(cfg, "silver", "Silver", now, ask), null, "higher, with a reason and proof: goes to the admin");
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, rate: f.rate - 100 })!, /ต่ำกว่าราคากลางระดับ Silver/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, trial: f.trial - 100 })!, /ราคาทดลองต่ำกว่าราคากลาง/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, trial: ask.rate + 100 })!, /ไม่เกินราคาต่อครั้ง/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, rate: f.max + 100 })!, /สูงสุด/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, rate: now.rate })!, /เท่าที่ใช้อยู่/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, reason: "แพง" })!, /เหตุผล/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, files: [] })!, /หลักฐาน/, "proof is needed");
  assert.equal(priceAskError(cfg, "silver", "Silver", now, { ...ask, files: [], link: "https://example.com/p" }), null, "a link alone is proof");
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, link: "javascript:alert(1)" })!, /https/);
  assert.match(priceAskError(cfg, "silver", "Silver", now, { ...ask, rate: NaN })!, /ตัวเลข/);
  // the floor moved before the admin decided (standard prices raised): approval is refused
  const raised = structuredClone(cfg);
  raised.session.standard.silver.rate = ask.rate + 10000;
  assert.equal(priceAskStillOk(cfg, "silver", ask), true);
  assert.equal(priceAskStillOk(raised, "silver", ask), false, "checked again when approved");
  // a special price wins over the standard one once approved
  assert.equal(sessionPrice(cfg, "silver", null, { rate: ask.rate, trial: ask.trial }).source, "admin");
});

test("proof files stay in the trainer's own folder, up to 5", () => {
  const U = "6086ca04-82db-4d14-bebd-5037da9ef825";
  assert.deepEqual(parsePriceFiles(U, JSON.stringify([{ name: "ใบเสร็จ.jpg", path: `${U}/1-a.jpg` }])), [{ name: "ใบเสร็จ.jpg", path: `${U}/1-a.jpg` }]);
  assert.deepEqual(parsePriceFiles(U, ""), [], "none is fine (a link may do)");
  assert.equal(typeof parsePriceFiles(U, JSON.stringify([{ name: "x", path: "other/1.jpg" }])), "string");
  assert.equal(typeof parsePriceFiles(U, JSON.stringify([{ name: "x", path: `${U}/../x.jpg` }])), "string");
  assert.equal(typeof parsePriceFiles(U, JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ name: "x", path: `${U}/${i}.jpg` })))), "string");
  assert.equal(typeof parsePriceFiles(U, "{bad"), "string");
  const named = parsePriceFiles(U, JSON.stringify([{ name: "", path: `${U}/1.jpg` }]));
  assert.ok(Array.isArray(named) && named[0].name.length >= 2, "a name the database accepts");
});
