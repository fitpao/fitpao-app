// Logic checks for renewals, monthly reports and trainer rank (no database needed): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonthsClamped, membershipFrom, type SubscriptionWithPackage } from "./subscription";
import { buildReportStats, monthNo, reportDraft, reportDueIn, signed } from "./report";
import { meets, rankOf, RANKS, type RankStats } from "./rank";
import { addDays, todayISO } from "./dates";
import type { WorkoutWithExercises } from "@/types/db";

const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();
const pkg = (id: string, name = id) => ({ id, name, duration_months: 1, price_satang: 290000, description: null, features: [], is_active: true, sort_order: 0, tier: "standard" as const });
const sub = (id: string, start: number, end: number, p = pkg("pk1")): SubscriptionWithPackage => ({
  id, client_id: "c", package_id: p.id, status: "active", current_period_start: iso(start), current_period_end: iso(end),
  canceled_at: null, created_at: iso(start), renewal_nudged_at: null, upgrade_of: null, package: p,
});

test("renewal reminder shows in the last 14 days and hides once renewed", () => {
  const m = membershipFrom([sub("a", -20, 10)]);
  assert.equal(m.renewDue, true);
  assert.equal(m.daysLeft, 10);
  const renewed = membershipFrom([sub("a", -20, 10), sub("b", 10, 40, pkg("pk3", "3 เดือน"))]);
  assert.equal(renewed.renewDue, false);
  assert.equal(renewed.current?.id, "a", "a renewal bought early does not replace the current package");
  assert.equal(renewed.next?.id, "b");
  assert.equal(renewed.daysLeft, 40, "days left counts everything paid");
  assert.equal(membershipFrom([sub("a", -20, 30)]).renewDue, false);
});

test("expired package offers the same package again", () => {
  const m = membershipFrom([sub("a", -40, -5)]);
  assert.equal(m.expired, true);
  assert.equal(m.current, null);
  assert.equal(m.renewPackage?.id, "pk1");
  assert.equal(membershipFrom([]).expired, false, "never paid ≠ expired");
});

test("months never overflow into the next month", () => {
  assert.equal(addMonthsClamped(new Date(Date.UTC(2027, 0, 31, 3)), 1).toISOString().slice(0, 10), "2027-02-28");
  assert.equal(addMonthsClamped(new Date(Date.UTC(2028, 0, 31, 3)), 1).toISOString().slice(0, 10), "2028-02-29");
  assert.equal(addMonthsClamped(new Date(Date.UTC(2026, 10, 15, 3)), 3).toISOString().slice(0, 10), "2027-02-15");
});

test("monthly report numbers", () => {
  const today = todayISO();
  const from = addDays(today, -29);
  const ex = (name: string, w: number) => ({ id: name + w, workout_id: "w", position: 0, name, sets: 3, reps: "5", weight_kg: w, rest_seconds: null, tempo: null, notes: null,
    set_logs: [{ id: "s" + w, workout_exercise_id: "e", client_id: "c", set_number: 1, reps: 5, weight_kg: w, rpe: null, logged_at: iso(0) }] });
  const wo = (d: number, done: boolean, w: number): WorkoutWithExercises => ({
    id: "w" + d, program_id: "p", client_id: "c", scheduled_date: addDays(today, d), title: "", notes: null, is_rest_day: false, position: 0,
    workout_exercises: [ex("Back Squat", w), ex("Calf Raise", 40)],
    workout_checkins: done ? { workout_id: "w" + d, client_id: "c", completed_at: iso(d), rating: 4, client_note: null } : null,
  });
  const body = (d: number, kg: number, waist: number | null) => ({ id: "b" + d, client_id: "c", log_date: addDays(today, d), weight_kg: kg, body_fat_pct: null, muscle_kg: null, waist_cm: waist, hip_cm: null, chest_cm: null, arm_cm: null, thigh_cm: null, note: null, photo_path: null, created_at: iso(d) });
  const s = buildReportStats(
    { workouts: [wo(-20, true, 100), wo(-10, false, 100), wo(-3, true, 105), wo(0, false, 105)], body: [body(-40, 74, 82), body(-15, 74.6, 81.5), body(-2, 75.1, 81)], mealPhotoDates: [from, from, today], formChecks: 2 },
    from, today,
  );
  assert.equal(s.planned, 3, "today's unfinished session is not counted as missed");
  assert.equal(s.done, 2);
  assert.deepEqual(s.lifts, [{ name: "Back Squat", from: 100, to: 105 }]);
  assert.deepEqual(s.weight, [74, 75.1], "starts from the last reading before the window");
  assert.deepEqual(s.waist, [82, 81]);
  assert.equal(s.mealPhotoDays, 2);
  assert.equal(s.volumeKg, 100 * 5 + 40 * 5 + 105 * 5 + 40 * 5);
  const d = reportDraft("สมชาย", s);
  assert.match(d.note, /Back Squat ขึ้นจาก 100 เป็น 105 kg/);
  assert.ok(d.next.length >= 2 && d.next.length <= 3);
  assert.equal(signed(1.1), "+1.1");
  assert.equal(signed(-0.5), "−0.5");
});

test("report schedule", () => {
  const today = todayISO();
  assert.equal(monthNo(iso(-95), today), 4);
  assert.equal(reportDueIn(null, iso(-30), today), -2);
  assert.equal(reportDueIn(iso(-3), iso(-90), today), 25);
});

test("rank needs all four, missing data does not block a new coach", () => {
  const st = (o: Partial<RankStats>): RankStats => ({ active: 0, revenue: 0, renewal: null, renewed: 0, ended: 0, service: null, parts: [], ...o });
  assert.equal(rankOf(st({})), "bronze");
  assert.equal(rankOf(st({ active: 3, revenue: 3_660_000, renewal: 50, service: 92 })), "silver");
  assert.equal(rankOf(st({ active: 9, revenue: 6_000_000, renewal: 50, service: 92 })), "silver", "renewal below 55% keeps Gold out");
  assert.equal(rankOf(st({ active: 20, revenue: 20_000_000, renewal: 80, service: 95 })), "platinum");
  assert.equal(meets(st({ active: 3, revenue: 2_000_000 }), "silver"), true);
  assert.ok(RANKS.platinum.feePct < RANKS.bronze.feePct && RANKS.platinum.holdDays < RANKS.bronze.holdDays);
});
