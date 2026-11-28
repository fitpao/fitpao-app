// กระเป๋ารายได้: one wallet, told apart by channel (README 6.32): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { byChannel, entryCost, lastMonths, monthlySplit, monthOf, onlineIncome, packIncome, type PaidPack } from "./wallet";

const pack = (x: Partial<PaidPack> = {}): PaidPack => ({
  id: "k1", mode: "gym", kind: "pack", sessions: 10, refunded_sessions: 0, price_satang: 765000, venue_fee_satang: 5000, travel_fee_satang: 0,
  subsidy_satang: 90000, voucher_off_satang: 0, fee_pct: 17, hold_days: 5, paid_at: "2026-11-05T10:00:00+07:00", client_name: "ลูกค้า ก", place: "ฟิตเนสอารีย์", ...x,
});

test("a ที่ยิม pack counts as trainer_balance does", () => {
  // the festival pack of the database test: the client's price + the platform's share, less 17%
  const r = packIncome(pack());
  assert.equal(r.net, 855000 - Math.round(855000 * 0.17));
  assert.equal(r.channel, "gym");
  assert.equal(r.availableAt, new Date(Date.parse("2026-11-05T10:00:00+07:00") + 5 * 86_400_000).toISOString());
  // refunded sessions come off proportionally; the gym's entry fee is never the trainer's
  const half = packIncome(pack({ subsidy_satang: 0, refunded_sessions: 5 }));
  const part = 765000 - Math.round(765000 * 5 / 10);
  assert.equal(half.net, part - Math.round(part * 0.17));
  // outside a gym: travel is all the trainer's, no fee on it
  const mobile = packIncome(pack({ mode: "mobile", subsidy_satang: 0, venue_fee_satang: 0, travel_fee_satang: 20000, place: "คอนโด ซอยอารีย์ 5" }));
  assert.equal(mobile.channel, "mobile");
  assert.equal(mobile.net, 765000 - Math.round(765000 * 0.17) + 20000 * 10);
  assert.match(mobile.what, /แพ็ก 10 ครั้ง · คอนโด/);
});

test("an online payment uses the fee it was paid under", () => {
  const r = onlineIncome({ id: "p1", client_name: null, amount_satang: 290000, paid_at: "2026-11-01T09:00:00+07:00", fee_pct: 14, hold_days: 3 }, { feePct: 20, holdDays: 7 });
  assert.equal(r.net, 290000 - 40600);
  assert.equal(r.client, "ลูกค้า");
  const old = onlineIncome({ id: "p2", client_name: "x", amount_satang: 100000, paid_at: "2026-11-01T09:00:00+07:00", fee_pct: null, hold_days: null }, { feePct: 20, holdDays: 7 });
  assert.equal(old.net, 80000, "no fee recorded: today's");
});

test("totals by channel and by month (Bangkok)", () => {
  const rows = [
    onlineIncome({ id: "a", client_name: "x", amount_satang: 290000, paid_at: "2026-11-01T00:30:00+07:00", fee_pct: 20, hold_days: 7 }, { feePct: 20, holdDays: 7 }),
    packIncome(pack({ subsidy_satang: 0 })),
    packIncome(pack({ id: "k2", mode: "mobile", subsidy_satang: 0, paid_at: "2026-10-31T23:30:00+07:00" })),
  ];
  assert.equal(monthOf("2026-10-31T17:30:00Z"), "2026-11", "Bangkok time decides the month");
  const all = byChannel(rows);
  assert.equal(all.online.count, 1);
  assert.equal(all.gym.net, 765000 - Math.round(765000 * 0.17));
  assert.equal(all.mobile.count, 1);
  const months = lastMonths("2026-11-15", 3);
  assert.deepEqual(months, ["2026-09", "2026-10", "2026-11"]);
  const split = monthlySplit(rows, months);
  assert.equal(split[1].onsite, all.mobile.net);
  assert.equal(split[2].online, all.online.net);
  assert.equal(split[2].onsite, all.gym.net);
  assert.equal(split[2].total, split[2].online + split[2].onsite);
});

test("a day pass taken for a session at a partner gym without a card is money out (README 6.39)", () => {
  const e = entryCost({ id: "s1", starts_at: "2026-11-10T07:00:00+07:00", trainer_entry_satang: 15000, client_name: "ลูกค้า ก", gym: "ฟิตฮับ" });
  assert.equal(e.net, -15000);
  assert.equal(e.channel, "gym");
  assert.match(e.what, /บัตร 1 วัน ฟิตฮับ/);
  const c = byChannel([packIncome(pack()), e]);
  assert.equal(c.gym.count, 1, "a deduction isn't a sale");
  assert.equal(c.gym.net, packIncome(pack()).net - 15000);
});
