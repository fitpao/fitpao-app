// สมุดบัญชีรายรับ (README 6.67): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookLines, bookMonths, yearMonths } from "./account-book";
import { entryCost, onlineIncome, packIncome } from "./wallet";

const d = { feePct: 20, holdDays: 7 };
const income = [
  onlineIncome({ id: "a", client_name: "เอ", amount_satang: 300000, paid_at: "2026-10-10T10:00:00+07:00", fee_pct: 20, hold_days: 7 }, d),
  onlineIncome({ id: "b", client_name: "บี", amount_satang: 100000, paid_at: "2026-11-01T00:30:00+07:00", fee_pct: 14, hold_days: 7 }, d), // Bangkok November
  packIncome({ id: "k", mode: "mobile", kind: "pack", sessions: 4, refunded_sessions: 0, price_satang: 400000, venue_fee_satang: 0, travel_fee_satang: 10000, subsidy_satang: 0, voucher_off_satang: 0, fee_pct: 10, hold_days: 5, paid_at: "2026-11-05T10:00:00+07:00", client_name: "ซี", place: null }),
  entryCost({ id: "e", starts_at: "2026-11-06T18:00:00+07:00", trainer_entry_satang: 15000, client_name: "ซี", gym: "ยิม" }),
];
const payouts = [
  { id: "p1", amount_satang: 200000, status: "paid", requested_at: "2026-10-20T09:00:00+07:00", paid_at: "2026-10-21T09:00:00+07:00" },
  { id: "p2", amount_satang: 50000, status: "processing", requested_at: "2026-11-07T09:00:00+07:00", paid_at: null },
  { id: "p3", amount_satang: 99999, status: "failed", requested_at: "2026-11-08T09:00:00+07:00", paid_at: null },
];

test("months add up: gross − fee − costs = net, and they match the wallet rows", () => {
  const { rows, total } = bookMonths(income, payouts, ["2026-10", "2026-11"]);
  const [oct, nov] = rows;
  assert.deepEqual([oct.count, oct.gross, oct.fee, oct.net, oct.withdrawn], [1, 300000, 60000, 240000, 200000]);
  // Nov: online 1,000 less 14%; pack 4,000 less 10% + travel 4×100 in full; a 150 day pass out
  assert.equal(nov.count, 2);
  assert.equal(nov.gross, 100000 + 400000 + 40000);
  assert.equal(nov.fee, 14000 + 40000);
  assert.equal(nov.costs, 15000);
  assert.equal(nov.net, nov.gross - nov.fee - nov.costs);
  assert.equal(nov.withdrawn, 0, "a withdrawal still being transferred isn't counted");
  assert.equal(nov.byChannel.mobile, 360000 + 40000);
  assert.equal(total.net, income.reduce((a, r) => a + r.net, 0));
  assert.equal(total.withdrawn, 200000);
});

test("a month's lines carry a running balance from the months before", () => {
  const b = bookLines(income, payouts, "2026-11");
  assert.equal(b.opening, 240000 - 200000);
  assert.deepEqual(b.lines.map((l) => l.kind), ["in", "in", "cost", "out"], "oldest first; the failed withdrawal is left out");
  assert.equal(b.lines.at(-1)!.balance, b.lines.at(-2)!.balance, "being transferred: shown, balance unchanged");
  assert.equal(b.closing, 40000 + 86000 + 400000 - 40000 + 40000 - 15000);
});

test("year months stop at the month given", () => {
  assert.deepEqual(yearMonths(2026, "2026-03"), ["2026-01", "2026-02", "2026-03"]);
  assert.equal(yearMonths(2025, "2026-03").length, 12);
});
