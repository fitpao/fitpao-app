// The admin's money report (phase 2–3, step 7): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdRows, monthMoney, packSplit, sellerMoney, toCsv, type MoneyRows } from "./money-report";

const at = (d: string) => `${d}T10:00:00+07:00`;
const rows: MoneyRows = {
  online: [
    { amount_satang: 290000, fee_pct: 17, paid_at: at("2026-11-02"), status: "succeeded", trainer_id: "t1" },
    { amount_satang: 290000, fee_pct: 17, paid_at: at("2026-11-03"), status: "refunded", trainer_id: "t1" },
    { amount_satang: 99000, fee_pct: null, paid_at: at("2026-11-04"), status: "succeeded", trainer_id: null },
    { amount_satang: 290000, fee_pct: 20, paid_at: "2026-10-31T23:30:00+07:00", status: "succeeded", trainer_id: "t1" },
  ],
  packs: [
    // ฿9,000 list, 15% festival campaign (client ฿7,650, platform adds ฿900), ฿50 entry × 10 at g1, 2 sessions refunded
    { trainer_id: "t1", gym_id: "g1", price_satang: 765000, subsidy_satang: 90000, voucher_off_satang: 0, venue_fee_satang: 5000, travel_fee_satang: 0, sessions: 10, refunded_sessions: 2, fee_pct: 17, gym_fee_pct: 15, paid_at: at("2026-11-05"), status: "paid" },
    { trainer_id: "t2", gym_id: null, price_satang: 45000, subsidy_satang: 0, voucher_off_satang: 0, venue_fee_satang: 0, travel_fee_satang: 20000, sessions: 1, refunded_sessions: 0, fee_pct: 20, gym_fee_pct: 15, paid_at: at("2026-11-06"), status: "paid" },
    { trainer_id: "t2", gym_id: null, price_satang: 45000, subsidy_satang: 0, voucher_off_satang: 0, venue_fee_satang: 0, travel_fee_satang: 0, sessions: 1, refunded_sessions: 0, fee_pct: 20, gym_fee_pct: 15, paid_at: null, status: "pending" },
  ],
  gymOrders: [
    // day pass ฿150: campaign 20% → ฿120, partner code ฿10 → client pays ฿110, festival ฿15
    { gym_id: "g1", kind: "day", price_satang: 11000, subsidy_satang: 1500, voucher_off_satang: 1000, fee_pct: 15, paid_at: at("2026-11-07"), status: "paid" },
    { gym_id: "g1", kind: "member", price_satang: 120000, subsidy_satang: 0, voucher_off_satang: 0, fee_pct: 15, paid_at: at("2026-11-08"), status: "refunded" },
  ],
  ads: [{ gym_id: "g1", trainer_id: null, amount_satang: 280000, paid_at: at("2026-11-09") }, { gym_id: null, trainer_id: "t1", amount_satang: 70000, paid_at: null }],
};

test("a pack's parts after refunded sessions", () => {
  const s = packSplit(rows.packs[0]);
  assert.equal(s.part, 855000 - 171000, "trainer part ฿8,550 less 2/10");
  assert.equal(s.venue, 40000, "8 entries left");
  assert.equal(s.paid, 765000 - 153000 + 40000);
  assert.equal(s.subsidy, 90000 - 18000);
});

test("one month: who sold what and who got what", () => {
  const m = monthMoney(rows, "2026-11");
  assert.deepEqual(m.counts, { online: 2, packs: 2, gymOrders: 1, ads: 1 }, "refunds, pending and other months don't count");
  const t1 = m.trainers.find((t) => t.trainerId === "t1")!;
  assert.equal(t1.online.net, 290000 - 49300);
  assert.equal(t1.onsite.fee, Math.round(684000 * 0.17));
  assert.equal(m.trainers.find((t) => t.trainerId === "t2")!.onsite.travel, 20000, "travel goes to the trainer in full");
  const g1 = m.gyms[0];
  assert.equal(g1.day.gross, 13500, "client ฿110 + festival ฿15 + code ฿10");
  assert.equal(g1.venue.sessions, 8);
  assert.equal(m.platform.house, 99000, "no coach: all to the platform");
  assert.equal(m.platform.ads, 280000);
  assert.equal(m.platform.subsidy, 72000 + 1500, "the festival's cost");
  assert.equal(m.codes, 1000, "to bill the partner");
  // cash in (clients + partners) = cash out (trainers + gyms + platform)
  assert.equal(m.clientsPaid + m.codes, m.toTrainers + m.toGyms + m.platform.total);
  assert.equal(m.trainers[0].trainerId, "t1", "sorted by what they got");
});

test("money held for sellers now: in the hold, free, being transferred", () => {
  const now = Date.parse(at("2026-11-10"));
  const h = holdRows(rows);
  const all = h.reduce((a, r) => a + r.net, 0);
  const s = sellerMoney(h, [{ status: "processing", amount_satang: 100000 }, { status: "paid", amount_satang: 50000 }, { status: "failed", amount_satang: 999 }], now);
  assert.equal(s.pending + s.available + s.processing + s.paid, all, "every baht is somewhere");
  assert.ok(s.pending > 0, "the newest sales are still in the hold");
  assert.equal(s.processing, 100000);
});

test("CSV for the accountant keeps Thai and blocks formulas", () => {
  const csv = toCsv(["ชื่อ", "ยอด"], [["โค้ชต้น, ธนากร", 1000], ["=HYPERLINK(1)", -50]]);
  assert.ok(csv.startsWith("﻿ชื่อ,ยอด\r\n"));
  assert.ok(csv.includes('"โค้ชต้น, ธนากร",1000'));
  assert.ok(csv.includes(`"'=HYPERLINK(1)",-50`));
});

test("an outside trainer's day pass: off the trainer, to the gym, in the month it was held (README 6.39)", () => {
  const base = monthMoney(rows, "2026-11");
  const withEntries = monthMoney({ ...rows, entries: [
    { gym_id: "g1", trainer_id: "t1", trainer_entry_satang: 15000, gym_fee_pct: 15, starts_at: at("2026-11-10") },
    { gym_id: "g1", trainer_id: "t1", trainer_entry_satang: 15000, gym_fee_pct: 15, starts_at: at("2026-10-30") },
  ] }, "2026-11");
  const t = (m: typeof base) => m.trainers.find((x) => x.trainerId === "t1")!;
  const g = (m: typeof base) => m.gyms.find((x) => x.gymId === "g1")!;
  assert.equal(t(withEntries).net, t(base).net - 15000, "one session this month: ฿150 off the trainer");
  assert.equal(g(withEntries).net, g(base).net + 15000 - 2250, "the gym gets it less 15%");
  assert.equal(withEntries.platform.gym, base.platform.gym + 2250);
  assert.equal(withEntries.clientsPaid, base.clientsPaid, "not new money from clients: it moves from the trainer to the gym");
});
