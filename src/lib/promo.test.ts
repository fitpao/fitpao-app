// Fitness tests, campaigns, partner codes and ads (phase 3, step 6): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bpFlag, improvedTests, readTest, retestUps, testBand } from "./fitness";
import { adFlags, adHeld, blendAds, adRunning, bestVoucher, campaignPrice, checkAd, checkCampaign, checkJoin, checkVoucher, discounted, pickAds, platformShare, voucherOff, voucherTitle, type CampaignRow, type VoucherRow } from "./promo";
import { noFacts, questProgress, xpOf, XP } from "./quests";

const TODAY = "2026-11-13";
const camp = (o: Partial<CampaignRow> = {}): CampaignRow => ({ id: "c1", title: "ฟิตทั้งเมือง", subtitle: null, starts_on: "2026-11-10", ends_on: "2026-11-20", min_pct: 10, max_pct: 30, covers: ["day", "member", "pack"], festival: false, platform_pct: 0, banner_path: null, partner_id: null, tone1: "#ff7a45", tone2: "#e2461c", active: true, ...o });
const v = (o: Partial<VoucherRow> = {}): VoucherRow => ({ id: "v1", partner_id: "p1", kind: "pct", value: 10, max_off: 3000, min_spend: 10000, use_at: "app", applies_to: ["day"], detail: "x", quota: 10, starts_on: "2026-11-10", ends_on: "2026-11-20", active: true, ...o });

test("fitness test bands, the BP screen and retests", () => {
  assert.deepEqual([testBand("pushup", 9), testBand("pushup", 10), testBand("pushup", 25)], ["work", "ok", "good"]);
  assert.deepEqual([testBand("step", 99), testBand("step", 110), testBand("step", 121)], ["good", "ok", "work"], "lower recovery pulse is better");
  assert.equal(testBand("plank", null), null);
  assert.equal(bpFlag(162, 80), true);
  assert.equal(bpFlag(128, 101), true);
  assert.equal(bpFlag(128, 82), false);
  assert.deepEqual(improvedTests({ day: "a", pushup: 20, plank: 95 }, { day: "b", pushup: 26, plank: 100 }), ["Push-up ต่อเนื่อง"], "plank was already good");
  assert.deepEqual(retestUps([{ day: "2026-11-10", pushup: 26 }, { day: "2026-10-01", pushup: 20 }, { day: "2026-11-12", pushup: 22 }]).map((r) => r.day), ["2026-11-10"], "sorted by day; going down doesn't count");
  assert.deepEqual(readTest({ pushup: "20", plank: "", reach: "4.5", sys: "128", dia: "82" }), { rhr: null, sys: 128, dia: 82, pushup: 20, plank: null, reach: 4.5, step: null });
  assert.throws(() => readTest({}), /อย่างน้อย 1/);
  assert.throws(() => readTest({ pushup: "500" }), /Push-up/);
  assert.throws(() => readTest({ pushup: "20.5" }), /จำนวนเต็ม/);
});

test("fitness tests earn XP and finish the retest quest", () => {
  const f = { ...noFacts(), tests: [{ day: "2026-10-01", pushup: 20 }, { day: "2026-11-10", pushup: 26 }] };
  assert.equal(xpOf(f, TODAY).total, XP.assessment * 2 + XP.retest);
  const p = questProgress(f, { id: "q", metric: "retest_up", target: 1, period: "once", gym_id: null }, { today: TODAY, partnerGyms: [] });
  assert.deepEqual([p.value, p.done], [1, true]);
});

test("campaign prices: the best live join for the item, whole baht, festival share", () => {
  assert.equal(discounted(129000, 15), 109700, "฿1,290 − 15% = ฿1,096.50 → ฿1,097");
  const plain = campaignPrice(15000, "day", [{ pct: 20, campaign: camp() }, { pct: 25, campaign: camp({ id: "c2", title: "เก่า", ends_on: "2026-11-12" }) }], TODAY);
  assert.deepEqual(plain, { list: 15000, price: 12000, pct: 20, subsidy: 0, campaignId: "c1", campaignTitle: "ฟิตทั้งเมือง" }, "an ended campaign doesn't count");
  assert.equal(campaignPrice(15000, "pt", [{ pct: 20, campaign: camp() }], TODAY).pct, 0, "PT isn't in this campaign");
  const fest = campaignPrice(900000, "pack", [{ pct: 15, campaign: camp({ festival: true, platform_pct: 10 }) }], TODAY);
  assert.deepEqual([fest.price, fest.subsidy], [765000, 90000], "client pays ฿7,650; the platform adds ฿900");
  assert.equal(platformShare(camp({ festival: true, platform_pct: 10 }), 8), 8, "never more than the discount");
  assert.equal(campaignPrice(15000, "day", [{ pct: 20, campaign: camp({ active: false }) }], TODAY).pct, 0, "the admin stopped it");
  assert.equal(checkJoin(camp(), 35, TODAY), "ส่วนลด 10–30%");
  assert.equal(checkJoin(camp(), 20, TODAY), null);
  assert.equal(checkJoin(camp({ ends_on: "2026-11-12" }), 20, TODAY), "แคมเปญนี้จบแล้ว");
  assert.equal(checkCampaign({ title: "ปีใหม่", starts_on: "2026-12-26", ends_on: "2027-01-10", min_pct: 15, max_pct: 40, covers: ["pack"], festival: true, platform_pct: 10 }), null);
  assert.match(checkCampaign({ title: "ปีใหม่", starts_on: "2026-12-26", ends_on: "2027-01-10", min_pct: 5, max_pct: 40, covers: ["pack"], festival: true, platform_pct: 10 }) ?? "", /ไม่เกินส่วนลดต่ำสุด/);
  assert.ok(checkCampaign({ title: "x", starts_on: "2026-12-26", ends_on: "2027-01-10", min_pct: 15, max_pct: 40, covers: ["pack"], festival: false, platform_pct: 0 }));
});

test("partner codes: minimum spend, cap, at least ฿1 left, best one picked", () => {
  assert.equal(voucherOff(v(), 9000), 0, "below the minimum");
  assert.equal(voucherOff(v(), 15000), 1500);
  assert.equal(voucherOff(v(), 50000), 3000, "capped");
  assert.equal(voucherOff(v({ kind: "amount", value: 20000, max_off: null, min_spend: 0 }), 15000), 14900, "leaves ฿1 to pay");
  assert.equal(voucherTitle(v({ kind: "amount", value: 20000 })), "ลด 200 บาท");
  const claims = [{ id: "a", voucher: v() }, { id: "b", voucher: v({ id: "v2", kind: "amount", value: 2000, max_off: null, min_spend: 0 }) }, { id: "c", voucher: v({ id: "v3", use_at: "partner", applies_to: [] }) }];
  assert.deepEqual(bestVoucher(claims, "day", 15000, TODAY)?.claim.id, "b", "฿20 beats 10% of ฿150");
  assert.equal(bestVoucher(claims, "pack", 15000, TODAY), null, "not for packs");
  assert.equal(bestVoucher([{ id: "a", voucher: v({ ends_on: "2026-11-12" }) }], "day", 15000, TODAY), null, "expired");
  assert.equal(checkVoucher({ kind: "pct", value: 10, max_off: 3000, min_spend: 0, use_at: "app", applies_to: ["day"], code: null, detail: "บัตรรายวัน", quota: 100, starts_on: TODAY, ends_on: TODAY }), null);
  assert.ok(checkVoucher({ kind: "amount", value: 2000, max_off: null, min_spend: 0, use_at: "partner", applies_to: [], code: "hydro 20", detail: "ร้าน", quota: 100, starts_on: TODAY, ends_on: TODAY }));
});

test("ads: wording checks, what runs, who sees it", () => {
  assert.deepEqual(adFlags("ลด 10 กก. ใน 30 วัน การันตี"), ["อ้างผลลดน้ำหนักเป็นตัวเลข", "คำรับประกันผลลัพธ์"]);
  assert.deepEqual(adFlags("ซาวน่า + ฟรีเวทครบ"), []);
  const base = { owner: "trainer" as const, placement: "home", headline: "มือใหม่เริ่มกับโค้ช", body: "", cta: "ดูโปรไฟล์", tone: "navy", goals: [], daily: 10000, days: 7 };
  assert.equal(checkAd(base), null);
  assert.ok(checkAd({ ...base, cta: "ซื้อบัตร" }), "a gym's button");
  assert.ok(checkAd({ ...base, daily: 4000 }));
  assert.ok(checkAd({ ...base, body: "โทร 081-234-5678" }), "no phone numbers");
  const ad = (id: string, o: Record<string, unknown> = {}) => ({ id, placement: "home" as const, status: "active", starts_on: "2026-11-10", ends_on: "2026-11-16", goals: [] as string[], daily_satang: 10000, ...o });
  assert.equal(adRunning(ad("a", { ends_on: "2026-11-12" }), TODAY), false);
  const list = [ad("a"), ad("b", { daily_satang: 20000 }), ad("c", { goals: ["muscle_gain"] }), ad("d", { status: "paused" }), ad("e", { placement: "search" })];
  const ids = (xs: { id: string }[]) => xs.map((a) => a.id).sort();
  assert.deepEqual(ids(pickAds(list, "home", null, TODAY, 5)), ["a", "b"], "running home ads only; goal ads only for that goal");
  assert.deepEqual(ids(pickAds(list, "home", "muscle_gain", TODAY, 5)), ["a", "b", "c"]);
  assert.deepEqual(pickAds(list, "home", null, TODAY, 1, () => 0.9).map((a) => a.id), ["b"], "the draw lands on the bigger budget's share");
  assert.deepEqual(pickAds(list, "home", null, TODAY, 1, () => 0.1).map((a) => a.id), ["a"], "…and sometimes on the smaller one");
});

test("ads: one slot rotates, each ad seen in line with its budget (a smaller ad isn't starved)", () => {
  const ad = (id: string, daily: number) => ({ id, placement: "search" as const, status: "active", starts_on: "2026-11-10", ends_on: "2026-11-16", goals: [] as string[], daily_satang: daily });
  const list = [ad("big", 30000), ad("mid", 20000), ad("small", 5000)];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seen: Record<string, number> = { big: 0, mid: 0, small: 0 };
  for (let i = 0; i < 11000; i++) seen[pickAds(list, "search", null, TODAY, 1, rand)[0].id]++;
  assert.ok(seen.small > 600 && seen.small < 1400, `small ≈ 1/11 of views (${seen.small})`);
  assert.ok(seen.big > 5400 && seen.big < 6600, `big ≈ 6/11 of views (${seen.big})`);
  assert.equal(new Set(pickAds(list, "search", null, TODAY, 3, rand).map((a) => a.id)).size, 3, "never the same ad twice in one draw");
  assert.equal(adHeld({ status: "paused", held: true }), true);
  assert.equal(adHeld({ status: "paused", held: false }), false, "the owner's own pause");
});

// in-list ads (README 6.43): paid cards at the 2nd and 6th place of the find lists, no one twice
test("blendAds: places, dedupe, short lists", () => {
  const ids = (xs: { item: string; ad: boolean }[]) => xs.map((x) => (x.ad ? `[${x.item}]` : x.item)).join(" ");
  const org = ["a", "b", "c", "d", "e", "f", "g"];
  assert.equal(ids(blendAds(org, ["x", "y"], (t) => t)), "a [x] b c d [y] e f g");
  assert.equal(ids(blendAds(org, ["c"], (t) => t)), "a [c] b d e f g");
  assert.equal(ids(blendAds(["a"], ["x", "y"], (t) => t)), "a [x] [y]");
  assert.equal(ids(blendAds([], ["x"], (t) => t)), "[x]");
  assert.equal(blendAds(org, ["x", "y", "z"], (t) => t).filter((x) => x.ad).length, 2);
  assert.equal(ids(blendAds(org, [], (t) => t)), "a b c d e f g");
});
