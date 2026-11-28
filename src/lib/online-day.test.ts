// เทรนออนไลน์วันนี้ (README 6.40): the day at a glance — training, meals against the plan, supplements — and its
// timeline. npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayScore, onlineDay, type DayInput, type DayWorkout } from "./online-day";
import type { Meal } from "@/types/db";

const D = "2026-12-01";
const at = (hhmm: string) => new Date(`${D}T${hhmm}:00+07:00`).toISOString();
const meal = (id: string, slot: Meal["slot"], kcal: number, p: number, position = 0): Meal => ({
  id, meal_plan_id: "plan", client_id: "c", scheduled_date: D, slot, position, name: `เมนู ${id}`, description: null, calories: kcal, protein_g: p, carbs_g: 10, fat_g: 5,
});
const workout = (o: Partial<DayWorkout> = {}): DayWorkout => ({
  id: "w", title: "Lower A", notes: null, is_rest_day: false, checkin: null,
  exercises: [
    { id: "e1", name: "Back Squat", sets: 4, reps: "6", weight_kg: 100, position: 0, logged: 0 },
    { id: "e2", name: "RDL", sets: 3, reps: "8", weight_kg: 80, position: 1, logged: 0 },
  ],
  ...o,
});
const day = (o: Partial<DayInput> = {}): DayInput => ({
  date: D, workouts: [workout()], meals: [meal("m2", "lunch", 600, 40), meal("m1", "breakfast", 400, 30)], logs: [],
  target: { kcal: 2000, p: 150, c: 200, f: 60 },
  supps: [
    { id: "s1", name: "Creatine", dose: "5 g", timing: "meal", taken_at: null },
    { id: "s2", name: "Vitamin D3", dose: "1,000 IU", timing: "breakfast", taken_at: null },
  ],
  body: null, forms: [], sent: [], replies: 0, ...o,
});

test("nothing done yet: training 1 + meals + supplements", () => {
  const x = onlineDay(day());
  assert.deepEqual(x.checks.map((c) => `${c.key}${c.done}/${c.total}`), ["train0/1", "meals0/2", "supps0/2"]);
  assert.equal(x.total, 5);
  assert.equal(x.done, 0);
  assert.equal(x.events.length, 0);
  assert.deepEqual(x.meals.map((m) => m.meal.id), ["m1", "m2"], "meals in the order of the day");
});

test("sets logged, then the check-in", () => {
  const w = workout();
  w.exercises[0].logged = 2;
  let x = onlineDay(day({ workouts: [w] }));
  assert.deepEqual(x.sets, { done: 2, total: 7 });
  assert.equal(x.checks[0].line, "บันทึกแล้ว 2/7 เซ็ต");
  assert.equal(x.events[0].title, "กำลังฝึก: Lower A");
  w.exercises[1].logged = 9;
  assert.equal(onlineDay(day({ workouts: [w] })).sets.done, 5, "sets beyond the program don't count");
  w.checkin = { completed_at: at("18:30"), rating: 3, client_note: "หลังตึง" };
  x = onlineDay(day({ workouts: [w] }));
  assert.equal(x.checks[0].done, 1);
  assert.equal(x.checks[0].line, "เสร็จแล้ว · รู้สึกพอดี");
  assert.match(x.events[0].title, /^ฝึกเสร็จ: Lower A$/);
  assert.match(x.events[0].sub ?? "", /หลังตึง/);
});

test("a meal photo counts that meal; an off-plan photo doesn't add to what's eaten", () => {
  const x = onlineDay(day({ logs: [
    { id: "l1", meal_id: "m1", created_at: at("07:10"), client_note: null, trainer_feedback: "ดีมาก" },
    { id: "l2", meal_id: null, created_at: at("15:00"), client_note: "ขนม", trainer_feedback: null },
  ] }));
  assert.equal(x.checks[1].line, "ส่งรูปแล้ว 1 จาก 2 มื้อ");
  assert.deepEqual([x.eaten.kcal, x.eaten.p], [400, 30]);
  assert.equal(x.offPlan.length, 1);
  assert.deepEqual(x.events.map((e) => e.title), ["ส่งรูปมื้อเช้า: เมนู m1", "ส่งรูปมื้อนอกแผน"]);
  assert.match(x.events[0].sub ?? "", /โค้ชตอบแล้ว/);
});

test("supplements ticked together are one line; the timeline is in time order, weight (no time) last", () => {
  const x = onlineDay(day({
    supps: [
      { id: "s1", name: "Creatine", dose: "5 g", timing: "meal", taken_at: at("12:00") },
      { id: "s2", name: "Vitamin D3", dose: "1,000 IU", timing: "breakfast", taken_at: at("12:00") },
    ],
    body: { weight_kg: 71.4, body_fat_pct: 18 },
    forms: [{ exercise_name: "Squat", status: "pending", score: null, created_at: at("06:30") }],
    sent: [at("09:00"), at("21:00")], replies: 1,
  }));
  assert.deepEqual(x.events.map((e) => e.kind), ["form", "supp", "chat", "body"]);
  assert.equal(x.events[1].title, "ทานอาหารเสริม 2 อย่าง");
  assert.equal(x.events[2].title, "ส่งข้อความหาโค้ช 2 ข้อความ");
  assert.equal(x.events[3].time, "");
  assert.equal(x.checks[2].line, "ทานครบแล้ว");
  assert.equal(x.weight, 71.4);
});

test("a rest day has nothing to tick for training", () => {
  const x = onlineDay(day({ workouts: [workout({ is_rest_day: true, exercises: [] })], meals: [], supps: [] }));
  assert.equal(x.workout?.is_rest_day, true);
  assert.equal(x.total, 0);
  assert.equal(x.checks.length, 0);
});

test("dayScore: the home's online card says the same as the page", () => {
  assert.deepEqual(dayScore({ train: { done: true }, meals: { planned: 4, sent: 2 }, supps: { due: 3, taken: 3 } }), { done: 6, total: 8 });
  assert.deepEqual(dayScore({ train: null, meals: { planned: 0, sent: 1 }, supps: { due: 0, taken: 0 } }), { done: 0, total: 0 }, "an off-plan photo on a day with no plan isn't a score");
  const x = onlineDay(day({ logs: [{ id: "l1", meal_id: "m2", created_at: at("12:00"), client_note: null, trainer_feedback: null }] }));
  assert.deepEqual({ done: x.done, total: x.total }, dayScore({ train: { done: false }, meals: { planned: 2, sent: 1 }, supps: { due: 2, taken: 0 } }));
});
