// Screening + auto plans: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedFood, computeTargets, FOODS, generateMealPlan, generateProgram, screen, type Intake } from "./intake";

const base = (o: Partial<Intake> = {}): Intake => ({
  clientId: "c", parq: [false, false, false, false, false, false, false], conditions: "", medications: "", conditionTags: [], surgeries: "",
  pregnant: false, emergencyName: "", emergencyPhone: "", allergyOther: "", consent: true, healthDoneAt: "x",
  sex: "male", age: 34, heightCm: 175, weightKg: 78, bodyFatPct: null, bia: null, activity: "light", goal: "fat_loss",
  experience: "beginner", daysPerWeek: 3, sessionMin: 60, equipment: "gym", injuries: [], diet: "omni", allergies: [], dislikes: "", mealsPerDay: 4,
  ...o,
});
const yes = (...qs: number[]) => [1, 2, 3, 4, 5, 6, 7].map((n) => qs.includes(n));

test("PAR-Q+ screening matches the database rule", () => {
  assert.equal(screen(base({ parq: yes(2) })).level, "clearance");
  assert.equal(screen(base({ parq: yes(7) })).level, "clearance");
  assert.equal(screen(base({ parq: yes(4, 5) })).level, "review");
  assert.equal(screen(base({ pregnant: true })).level, "review");
  assert.equal(screen(base({ injuries: [{ area: "knee", note: "" }] })).level, "adjusted");
  assert.equal(screen(base()).level, "clear");
});

test("energy and protein targets (Mifflin-St Jeor, fat loss)", () => {
  const t = computeTargets(base());
  assert.equal(t.bmr, 1709);
  assert.equal(t.kcal, 1880);
  assert.equal(t.p, 155);
  assert.ok(t.c > 80 && t.f > 30);
  const kidney = computeTargets(base({ conditionTags: ["โรคไต"] }));
  assert.ok(kidney.p <= 78 * 0.8 + 5, "kidney history caps protein");
  assert.ok(computeTargets(base({ sex: "female", weightKg: 45, heightCm: 150, age: 60, activity: "sedentary" })).kcal >= 1200, "never below the safety floor");
});

test("meal plan respects allergies and diet, and lands near the targets", () => {
  for (const o of [{ allergies: ["shellfish", "peanut"] as Intake["allergies"] }, { diet: "vegan" as const }, { diet: "pescatarian" as const, mealsPerDay: 5 as const }, { allergyOther: "กล้วย", dislikes: "เห็ด" }]) {
    const i = base(o);
    const t = computeTargets(i);
    const plan = generateMealPlan(i, t, "2026-11-09");
    assert.equal(plan.days.length, 7);
    for (const d of plan.days) {
      for (const m of d.meals) {
        const food = FOODS.find((f) => f.name === m.name);
        if (food) assert.equal(allowedFood(food, i), null, `${m.name} breaks ${JSON.stringify(o)}`);
        if (o.allergyOther) assert.ok(!m.name.includes("กล้วย") && !m.desc.includes("กล้วย"), `${m.name} has banana`);
      }
      const kcal = d.meals.reduce((a, m) => a + m.kcal, 0);
      const p = d.meals.reduce((a, m) => a + m.p, 0);
      assert.ok(Math.abs(kcal - t.kcal) / t.kcal <= 0.12, `${JSON.stringify(o)} ${d.date}: ${kcal} vs ${t.kcal} kcal`);
      assert.ok(p >= t.p * 0.8, `${JSON.stringify(o)} ${d.date}: protein ${p} vs ${t.p}`);
      const f = d.meals.reduce((a, m) => a + m.f, 0);
      assert.ok(f >= t.f * 0.7 && f <= t.f * 1.3, `${JSON.stringify(o)} ${d.date}: fat ${f} vs ${t.f}`);
    }
  }
});

test("program avoids injured joints and holds back when clearance is needed", () => {
  const knee = generateProgram(base({ injuries: [{ area: "knee", note: "ACL 2023" }], daysPerWeek: 4 }), "2026-11-09");
  const names = knee.days.flatMap((d) => d.exercises.map((e) => e.name));
  assert.ok(!names.includes("Back Squat") && !names.includes("Bulgarian Split Squat"));
  assert.ok(knee.substitutions.some((s) => s.from === "Back Squat"));
  assert.deepEqual(knee.days.filter((d) => !d.rest).map((d) => d.title), ["Upper", "Lower", "Upper", "Lower"]);

  const held = generateProgram(base({ parq: yes(1), daysPerWeek: 5, experience: "advanced" }), "2026-11-09");
  assert.ok(held.days.filter((d) => !d.rest).length <= 3, "at most 3 days until cleared");
  assert.ok(held.days.flatMap((d) => d.exercises).every((e) => e.sets <= 2), "low volume until cleared");
  assert.ok(held.rules.some((r) => r.includes("ห้ามกลั้นหายใจ")), "blood pressure breathing rule");
});
