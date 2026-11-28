// เทรนออนไลน์วันนี้ (README 6.40): what the client has done on a day — training, meals against the plan, supplements —
// and the day as one timeline (weight, form checks, chat too). Pure: /client/online loads the rows (online-day-data.ts).
// The page carries no ads (ads: the home banner and the find lists only).
import { MEAL_SLOT_LABEL, MEAL_SLOT_ORDER } from "@/lib/constants";
import { formatTime } from "@/lib/dates";
import { TIMING, type SuppTiming } from "@/lib/supps";
import type { Meal, MealLog, MealSlot } from "@/types/db";

export const FEEL = ["เบามาก", "เบา", "พอดี", "หนัก", "หนักสุด"];

export interface DayExercise { id: string; name: string; sets: number; reps: string; weight_kg: number | null; position: number; logged: number }
export interface DayWorkout { id: string; title: string; notes: string | null; is_rest_day: boolean; exercises: DayExercise[]; checkin: { completed_at: string; rating: number | null; client_note: string | null } | null }
export interface DaySupp { id: string; name: string; dose: string; timing: SuppTiming; taken_at: string | null }
export interface DayInput {
  date: string;
  workouts: DayWorkout[];
  meals: Meal[];
  logs: Pick<MealLog, "id" | "meal_id" | "created_at" | "client_note" | "trainer_feedback">[];
  target: { kcal: number | null; p: number | null; c: number | null; f: number | null } | null;
  supps: DaySupp[];
  body: { weight_kg: number; body_fat_pct: number | null } | null;
  forms: { exercise_name: string; status: string; score: number | null; created_at: string }[];
  /** the client's own messages that day, and how many came back */
  sent: string[];
  replies: number;
}
export type DayKind = "train" | "meal" | "supp" | "body" | "form" | "chat";
export interface DayEvent { kind: DayKind; at: string | null; time: string; title: string; sub?: string }
export interface DayCheck { key: "train" | "meals" | "supps"; label: string; done: number; total: number; line: string }
export interface OnlineDay {
  date: string;
  workout: DayWorkout | null;
  sets: { done: number; total: number };
  meals: { meal: Meal; logs: DayInput["logs"] }[];
  offPlan: DayInput["logs"];
  eaten: { kcal: number; p: number; c: number; f: number };
  target: DayInput["target"];
  supps: DaySupp[];
  weight: number | null;
  forms: number;
  checks: DayCheck[];
  done: number;
  total: number;
  events: DayEvent[];
}

/** the three things the coach planned for a day, as done/total (the home's online card uses this too) */
export function dayScore(x: { train?: { done: boolean } | null; meals: { planned: number; sent: number }; supps: { due: number; taken: number } }) {
  const done = (x.train?.done ? 1 : 0) + Math.min(x.meals.sent, x.meals.planned) + Math.min(x.supps.taken, x.supps.due);
  const total = (x.train ? 1 : 0) + x.meals.planned + x.supps.due;
  return { done, total };
}

export function onlineDay(i: DayInput): OnlineDay {
  const workout = i.workouts.find((w) => !w.is_rest_day) ?? i.workouts[0] ?? null;
  const training = workout && !workout.is_rest_day ? workout : null;
  const sets = training ? { done: training.exercises.reduce((n, e) => n + Math.min(e.logged, e.sets), 0), total: training.exercises.reduce((n, e) => n + e.sets, 0) } : { done: 0, total: 0 };
  const planned = [...i.meals].sort((a, b) => MEAL_SLOT_ORDER[a.slot as MealSlot] - MEAL_SLOT_ORDER[b.slot as MealSlot] || a.position - b.position);
  const logs = [...i.logs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const meals = planned.map((meal) => ({ meal, logs: logs.filter((l) => l.meal_id === meal.id) }));
  const offPlan = logs.filter((l) => !l.meal_id || !planned.some((m) => m.id === l.meal_id));
  const eaten = meals.filter((x) => x.logs.length).reduce((t, { meal: m }) => ({ kcal: t.kcal + (m.calories ?? 0), p: t.p + Number(m.protein_g ?? 0), c: t.c + Number(m.carbs_g ?? 0), f: t.f + Number(m.fat_g ?? 0) }), { kcal: 0, p: 0, c: 0, f: 0 });

  const checks: DayCheck[] = [];
  if (training)
    checks.push({ key: "train", label: "ฝึก", done: training.checkin ? 1 : 0, total: 1,
      line: training.checkin ? `เสร็จแล้ว${training.checkin.rating ? ` · รู้สึก${FEEL[training.checkin.rating - 1]}` : ""}` : sets.done ? `บันทึกแล้ว ${sets.done}/${sets.total} เซ็ต` : `${training.title} · ${training.exercises.length} ท่า` });
  const sent = meals.filter((x) => x.logs.length).length;
  if (meals.length) checks.push({ key: "meals", label: "มื้ออาหาร", done: sent, total: meals.length, line: sent === meals.length ? "ส่งรูปครบทุกมื้อ" : `ส่งรูปแล้ว ${sent} จาก ${meals.length} มื้อ` });
  const taken = i.supps.filter((s) => s.taken_at).length;
  if (i.supps.length) checks.push({ key: "supps", label: "อาหารเสริม", done: taken, total: i.supps.length, line: taken === i.supps.length ? "ทานครบแล้ว" : `ทานแล้ว ${taken} จาก ${i.supps.length}` });

  const events: DayEvent[] = [];
  const ev = (kind: DayKind, at: string | null, title: string, sub?: string) => events.push({ kind, at, time: at ? formatTime(at) : "", title, ...(sub ? { sub } : {}) });
  if (training?.checkin) ev("train", training.checkin.completed_at, `ฝึกเสร็จ: ${training.title}`, [`${sets.done}/${sets.total} เซ็ต`, training.checkin.rating ? `รู้สึก${FEEL[training.checkin.rating - 1]}` : "", training.checkin.client_note ?? ""].filter(Boolean).join(" · "));
  else if (training && sets.done) ev("train", null, `กำลังฝึก: ${training.title}`, `บันทึกแล้ว ${sets.done}/${sets.total} เซ็ต`);
  for (const l of logs) {
    const m = planned.find((x) => x.id === l.meal_id);
    ev("meal", l.created_at, m ? `ส่งรูป${MEAL_SLOT_LABEL[m.slot as MealSlot]}: ${m.name}` : "ส่งรูปมื้อนอกแผน", [m?.calories ? `${m.calories} kcal` : "", l.client_note ?? "", l.trainer_feedback ? "โค้ชตอบแล้ว" : ""].filter(Boolean).join(" · ") || undefined);
  }
  // supplements ticked together are one line
  const byTime = new Map<string, { at: string; items: DaySupp[] }>();
  for (const s of i.supps) if (s.taken_at) {
    const k = formatTime(s.taken_at);
    const g = byTime.get(k) ?? { at: s.taken_at, items: [] };
    g.items.push(s);
    byTime.set(k, g);
  }
  for (const g of byTime.values()) ev("supp", g.at, g.items.length === 1 ? `ทาน ${g.items[0].name}` : `ทานอาหารเสริม ${g.items.length} อย่าง`, g.items.length === 1 ? TIMING[g.items[0].timing] : g.items.map((s) => s.name).join(", "));
  if (i.body) ev("body", null, `ชั่งน้ำหนัก ${Number(i.body.weight_kg)} kg`, i.body.body_fat_pct != null ? `ไขมัน ${Number(i.body.body_fat_pct)}%` : undefined);
  for (const f of i.forms) ev("form", f.created_at, `ส่งคลิปตรวจฟอร์ม: ${f.exercise_name}`, f.status === "reviewed" ? `โค้ชตรวจแล้ว${f.score != null ? ` · ${f.score}/10` : ""}` : "รอโค้ชตรวจ");
  if (i.sent.length) ev("chat", [...i.sent].sort().at(-1)!, `ส่งข้อความหาโค้ช ${i.sent.length} ข้อความ`, i.replies ? `โค้ชตอบ ${i.replies} ข้อความ` : undefined);
  // timed things in order, then the ones with only a date
  events.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : a.at ? -1 : b.at ? 1 : 0));

  const { done, total } = dayScore({ train: training ? { done: !!training.checkin } : null, meals: { planned: meals.length, sent }, supps: { due: i.supps.length, taken } });
  return { date: i.date, workout, sets, meals, offPlan, eaten, target: i.target, supps: i.supps, weight: i.body ? Number(i.body.weight_kg) : null, forms: i.forms.length, checks, done, total, events };
}
