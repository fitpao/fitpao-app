"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { createMealPlan } from "@/actions/meals";
import { MEAL_SLOTS } from "@/lib/constants";
import { dateRange, formatThaiDate, periodEndDate } from "@/lib/dates";
import { caloriesFromMacros, sumMacros } from "@/lib/nutrition";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { TargetBar } from "@/components/ui/misc";
import type { MealSlot } from "@/types/db";

interface MealDraft {
  key: string;
  slot: MealSlot;
  name: string;
  description: string;
  protein_g: string;
  carbs_g: string;
  fat_g: string;
  calories: string; // ว่าง = คำนวณจาก macros อัตโนมัติ
}
interface DayDraft {
  date: string;
  meals: MealDraft[];
}

const uid = () => Math.random().toString(36).slice(2, 10);
const DEFAULT_SLOTS: MealSlot[] = ["breakfast", "lunch", "snack", "dinner"];
const newMeal = (slot: MealSlot): MealDraft => ({
  key: uid(),
  slot,
  name: "",
  description: "",
  protein_g: "",
  carbs_g: "",
  fat_g: "",
  calories: "",
});
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const kcalOf = (m: MealDraft) => (m.calories.trim() ? Number(m.calories) : caloriesFromMacros(m.protein_g, m.carbs_g, m.fat_g));

/** A draft to start from (e.g. generated from the client's intake); every field stays editable */
export interface MealPlanDraft {
  title: string;
  notes: string;
  targets: { protein: number; carbs: number; fat: number; calories: number };
  days: { date: string; meals: { slot: MealSlot; name: string; description: string; protein_g: number; carbs_g: number; fat_g: number; calories: number }[] }[];
}

export function MealPlanBuilder({ clientId, defaultStart, initial, onsite = false }: { clientId: string; defaultStart: string; initial?: MealPlanDraft; onsite?: boolean }) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [period, setPeriod] = useState<"daily" | "weekly">("weekly");
  const [startDate, setStartDate] = useState(defaultStart);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [targets, setTargets] = useState(
    initial ? { protein: String(initial.targets.protein), carbs: String(initial.targets.carbs), fat: String(initial.targets.fat), calories: String(initial.targets.calories) } : { protein: "", carbs: "", fat: "", calories: "" },
  );
  const [days, setDays] = useState<DayDraft[]>(() => {
    const byDate = new Map((initial?.days ?? []).map((d) => [d.date, d]));
    return dateRange(defaultStart, periodEndDate(defaultStart, "weekly")).map((date) => {
      const d = byDate.get(date);
      return d
        ? { date, meals: d.meals.map((m) => ({ key: uid(), slot: m.slot, name: m.name, description: m.description, protein_g: String(m.protein_g), carbs_g: String(m.carbs_g), fat_g: String(m.fat_g), calories: String(m.calories) })) }
        : { date, meals: DEFAULT_SLOTS.map(newMeal) };
    });
  });
  const [active, setActive] = useState(defaultStart);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const endDate = periodEndDate(startDate, period);
  const targetKcal = targets.calories.trim()
    ? Number(targets.calories)
    : caloriesFromMacros(targets.protein, targets.carbs, targets.fat) || null;

  function regenerate(start: string, p: "daily" | "weekly") {
    const byDate = new Map(days.map((d) => [d.date, d]));
    setDays(dateRange(start, periodEndDate(start, p)).map((date) => byDate.get(date) ?? { date, meals: DEFAULT_SLOTS.map(newMeal) }));
    setActive(start);
  }

  const day = days.find((d) => d.date === active) ?? days[0];
  const setDayMeals = (fn: (meals: MealDraft[]) => MealDraft[]) =>
    setDays((prev) => prev.map((d) => (d.date === day.date ? { ...d, meals: fn(d.meals) } : d)));
  const patchMeal = (key: string, patch: Partial<MealDraft>) =>
    setDayMeals((meals) => meals.map((m) => (m.key === key ? { ...m, ...patch } : m)));

  function copyToAllDays() {
    setDays((prev) => prev.map((d) => (d.date === day.date ? d : { date: d.date, meals: day.meals.map((m) => ({ ...m, key: uid() })) })));
  }

  const dayTotals = sumMacros(
    day.meals.filter((m) => m.name.trim()).map((m) => ({ ...m, calories: kcalOf(m) })),
  );

  function submit() {
    setError(null);
    const payload = {
      client_id: clientId,
      title,
      period,
      start_date: startDate,
      end_date: endDate,
      notes,
      target_calories: targetKcal,
      target_protein_g: num(targets.protein),
      target_carbs_g: num(targets.carbs),
      target_fat_g: num(targets.fat),
      days: days.map((d) => ({
        date: d.date,
        meals: d.meals
          .filter((m) => m.name.trim())
          .map((m) => ({
            slot: m.slot,
            name: m.name.trim(),
            description: m.description.trim(),
            calories: kcalOf(m),
            protein_g: num(m.protein_g),
            carbs_g: num(m.carbs_g),
            fat_g: num(m.fat_g),
          })),
      })),
    };
    startTransition(async () => {
      const res = await createMealPlan(payload, onsite);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="grid gap-4 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 md:grid-cols-2">
        <Label>
          ชื่อแผน
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น Cut สัปดาห์ที่ 3" />
        </Label>
        <div className="grid grid-cols-2 gap-3">
          <Label>
            รอบแผน
            <Select
              value={period}
              onChange={(e) => {
                const p = e.target.value as "daily" | "weekly";
                setPeriod(p);
                regenerate(startDate, p);
              }}
            >
              <option value="daily">รายวัน</option>
              <option value="weekly">รายสัปดาห์</option>
            </Select>
          </Label>
          <Label>
            วันเริ่ม
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setStartDate(e.target.value);
                regenerate(e.target.value, period);
              }}
            />
          </Label>
        </div>

        <fieldset className="md:col-span-2">
          <legend className="mb-1.5 text-sm font-medium">เป้าหมายต่อวัน</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["protein", "โปรตีน (g)"],
                ["carbs", "คาร์บ (g)"],
                ["fat", "ไขมัน (g)"],
                ["calories", "แคลอรี (kcal)"],
              ] as const
            ).map(([k, label]) => (
              <Label key={k}>
                <span className="text-xs font-normal text-muted">{label}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={targets[k]}
                  placeholder={k === "calories" && targetKcal ? String(targetKcal) : undefined}
                  onChange={(e) => setTargets((t) => ({ ...t, [k]: e.target.value }))}
                  className="num"
                />
              </Label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">เว้นแคลอรีว่างไว้ ระบบคำนวณจาก macros ให้ (P×4 + C×4 + F×9)</p>
        </fieldset>
        <Label>
          หมายเหตุถึงลูกค้า
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="น้ำ 3 ลิตร/วัน, เกลือไม่ต้องตัด ฯลฯ" />
        </Label>
      </section>

      {days.length > 1 && (
        <div className="flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="เลือกวัน">
          {days.map((d) => {
            const filled = d.meals.some((m) => m.name.trim());
            return (
              <button
                key={d.date}
                type="button"
                role="tab"
                aria-selected={d.date === day.date}
                onClick={() => setActive(d.date)}
                className={`shrink-0 rounded-md px-3 py-1.5 text-sm ${
                  d.date === day.date ? "bg-brand-fill text-on-brand" : "border border-line bg-surface text-muted"
                }`}
              >
                {formatThaiDate(d.date, "weekday")}
                {filled && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-green align-middle" />}
              </button>
            );
          })}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{formatThaiDate(day.date, "long")}</h2>
            {days.length > 1 && (
              <Button type="button" variant="secondary" size="sm" onClick={copyToAllDays}>
                ใช้เมนูวันนี้กับทุกวัน
              </Button>
            )}
          </div>
          {day.meals.map((m) => (
            <div key={m.key} className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
              <div className="flex gap-2">
                <Select
                  value={m.slot}
                  onChange={(e) => patchMeal(m.key, { slot: e.target.value as MealSlot })}
                  className="w-36 shrink-0"
                  aria-label="มื้อ"
                >
                  {MEAL_SLOTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </Select>
                <Input value={m.name} onChange={(e) => patchMeal(m.key, { name: e.target.value })} placeholder="ชื่อเมนู" aria-label="ชื่อเมนู" />
                <button
                  type="button"
                  onClick={() => setDayMeals((meals) => meals.filter((x) => x.key !== m.key))}
                  className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red"
                  aria-label="ลบมื้อนี้"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <Input
                value={m.description}
                onChange={(e) => patchMeal(m.key, { description: e.target.value })}
                placeholder="วัตถุดิบและปริมาณ เช่น อกไก่ 150g, ข้าวกล้อง 150g, ผักลวก"
                className="mt-2"
                aria-label="รายละเอียด"
              />
              <div className="mt-2 grid grid-cols-4 gap-2">
                {(
                  [
                    ["protein_g", "P (g)"],
                    ["carbs_g", "C (g)"],
                    ["fat_g", "F (g)"],
                    ["calories", "kcal"],
                  ] as const
                ).map(([k, label]) => (
                  <Label key={k}>
                    <span className="text-xs font-normal text-muted">{label}</span>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.1"
                      value={m[k]}
                      placeholder={k === "calories" ? String(kcalOf(m) || "") : undefined}
                      onChange={(e) => patchMeal(m.key, { [k]: e.target.value })}
                      className="num px-2"
                    />
                  </Label>
                ))}
              </div>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setDayMeals((meals) => [...meals, newMeal("snack")])}>
            <Plus size={16} /> เพิ่มมื้อ
          </Button>
        </section>

        <aside className="flex flex-col gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 lg:sticky lg:top-6">
          <h2 className="font-semibold">รวมวันนี้เทียบเป้า</h2>
          <TargetBar label="พลังงาน" value={dayTotals.calories} target={targetKcal} unit="kcal" />
          <TargetBar label="โปรตีน" value={dayTotals.protein_g} target={num(targets.protein)} unit="g" />
          <TargetBar label="คาร์บ" value={dayTotals.carbs_g} target={num(targets.carbs)} unit="g" />
          <TargetBar label="ไขมัน" value={dayTotals.fat_g} target={num(targets.fat)} unit="g" />
        </aside>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
        <FormError message={error} />
        <Button type="button" onClick={submit} disabled={pending || !title.trim()}>
          {pending ? "กำลังบันทึก…" : "บันทึกและส่งให้ลูกค้า"}
        </Button>
      </div>
    </div>
  );
}
