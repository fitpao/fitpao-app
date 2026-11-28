// Monthly progress report: numbers from the last 30 days, a draft the coach edits, and when the next one is due.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween, todayISO, toLocalISODate } from "@/lib/dates";
import type { BodyLog, ReportStats, WorkoutWithExercises } from "@/types/db";
import { adherenceRange, type Supplement } from "@/lib/supps";

export const REPORT_DAYS = 30;
/** the coach is reminded this many days after the last report (or after coaching started) */
export const REPORT_EVERY_DAYS = 28;
export const NOTE_MAX = 1500;
export const GOAL_MAX = 120;
export const GOALS_MAX = 5;

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(Math.round(n * 10) / 10)}`;
const kg = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

/** the latest reading on or before `from` (else the first inside), and the latest inside */
function span(logs: { date: string; v: number | null }[], from: string, to: string): [number, number] | null {
  const xs = logs.filter((l) => l.v != null && l.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const inside = xs.filter((l) => l.date >= from);
  if (!inside.length) return null;
  const start = xs.filter((l) => l.date < from).at(-1) ?? inside[0];
  const end = inside.at(-1)!;
  return start === end ? null : [Number(start.v), Number(end.v)];
}

export interface ReportInputs {
  workouts: WorkoutWithExercises[];
  body: BodyLog[];
  mealPhotoDates: string[];
  formChecks: number;
  supplements?: Pick<Supplement, "id" | "since" | "stopped_on" | "days">[];
  suppLogs?: { supplement_id: string; log_date: string }[];
}

export async function loadReportInputs(supabase: SupabaseClient, clientId: string, from: string, to: string): Promise<ReportInputs> {
  const [wo, body, meals, fc, supps, suppLogs] = await Promise.all([
    supabase
      .from("workouts")
      .select("*, workout_exercises(*, set_logs(*)), workout_checkins(*)")
      .eq("client_id", clientId)
      .gte("scheduled_date", from)
      .lte("scheduled_date", to)
      .order("scheduled_date"),
    supabase.from("body_logs").select("*").eq("client_id", clientId).lte("log_date", to).order("log_date"),
    supabase.from("meal_logs").select("log_date").eq("client_id", clientId).gte("log_date", from).lte("log_date", to),
    supabase.from("form_checks").select("id", { count: "exact", head: true }).eq("client_id", clientId).gte("created_at", `${from}T00:00:00+07:00`).lte("created_at", `${to}T23:59:59+07:00`),
    supabase.from("supplements").select("id, since, stopped_on, days").eq("client_id", clientId).lte("since", to),
    supabase.from("supplement_logs").select("supplement_id, log_date").eq("client_id", clientId).gte("log_date", from).lte("log_date", to),
  ]);
  return {
    workouts: (wo.data ?? []) as WorkoutWithExercises[],
    body: (body.data ?? []) as BodyLog[],
    mealPhotoDates: ((meals.data ?? []) as { log_date: string }[]).map((m) => m.log_date),
    formChecks: fc.count ?? 0,
    supplements: (supps.data ?? []) as ReportInputs["supplements"],
    suppLogs: (suppLogs.data ?? []) as ReportInputs["suppLogs"],
  };
}

export function buildReportStats(input: ReportInputs, from: string, to: string): ReportStats {
  // today's session counts as planned only once it is done
  const ws = input.workouts.filter((w) => !w.is_rest_day && (w.scheduled_date < to || w.workout_checkins));
  const done = ws.filter((w) => w.workout_checkins);
  let volumeKg = 0;
  const top = new Map<string, { first: number; last: number }>();
  for (const w of done)
    for (const e of [...w.workout_exercises].sort((a, b) => a.position - b.position)) {
      const sets = e.set_logs.filter((l) => (l.weight_kg ?? 0) > 0 && (l.reps ?? 0) > 0);
      sets.forEach((l) => (volumeKg += Number(l.weight_kg) * Number(l.reps)));
      if (!sets.length) continue;
      const best = Math.max(...sets.map((l) => Number(l.weight_kg)));
      const cur = top.get(e.name);
      top.set(e.name, cur ? { first: cur.first, last: best } : { first: best, last: best });
    }
  const lifts = [...top.entries()]
    .map(([name, v]) => ({ name, from: v.first, to: v.last }))
    .filter((l) => l.to !== l.from)
    .sort((a, b) => b.to - b.from - (a.to - a.from) || b.to - a.to) // biggest jump first; on a tie the heavier lift
    .slice(0, 4);
  const series = (k: "weight_kg" | "waist_cm" | "body_fat_pct") => input.body.map((l) => ({ date: l.log_date, v: l[k] == null ? null : Number(l[k]) }));
  return {
    planned: ws.length,
    done: done.length,
    volumeKg: Math.round(volumeKg),
    lifts,
    weight: span(series("weight_kg"), from, to),
    waist: span(series("waist_cm"), from, to),
    bodyFat: span(series("body_fat_pct"), from, to),
    mealPhotoDays: new Set(input.mealPhotoDates).size,
    formChecks: input.formChecks,
    ...(input.supplements?.length
      ? { supps: adherenceRange(input.supplements, input.suppLogs ?? [], new Set(input.workouts.filter((w) => !w.is_rest_day).map((w) => w.scheduled_date)), from, addDays(to, -1)) }
      : {}),
  };
}

/** month N with the coach, counted from when the client joined */
export const monthNo = (startedAt: string, to: string) => Math.max(1, Math.floor(daysBetween(toLocalISODate(startedAt), to) / 30) + 1);
export const reportWindow = (today = todayISO()) => ({ from: addDays(today, -(REPORT_DAYS - 1)), to: today });
/** days until the next report is due (negative = overdue) */
export const reportDueIn = (lastReportAt: string | null, startedAt: string, today = todayISO()) =>
  REPORT_EVERY_DAYS - daysBetween(toLocalISODate(lastReportAt ?? startedAt), today);

/** A first draft the coach edits */
export function reportDraft(firstName: string, s: ReportStats): { note: string; next: string[] } {
  const parts: string[] = [];
  const train = pct(s.done, s.planned);
  if (train != null)
    parts.push(
      train >= 90 ? `เดือนนี้วินัยดีมากครับ ฝึกครบ ${s.done} จาก ${s.planned} ครั้ง`
      : train >= 70 ? `เดือนนี้ฝึกไป ${s.done} จาก ${s.planned} ครั้ง ถือว่าดีครับ`
      : `เดือนนี้ฝึกได้ ${s.done} จาก ${s.planned} ครั้ง เดือนหน้ามาเก็บให้ครบกว่านี้กันครับ`,
    );
  const best = s.lifts.filter((l) => l.to > l.from).slice(0, 2);
  if (best.length) parts.push(best.map((l) => `${l.name} ขึ้นจาก ${kg(l.from)} เป็น ${kg(l.to)} kg`).join(" และ "));
  if (s.weight) {
    const dw = s.weight[1] - s.weight[0];
    const dWaist = s.waist ? s.waist[1] - s.waist[0] : null;
    parts.push(`น้ำหนักตัว ${signed(dw)} kg${dWaist != null ? ` รอบเอว ${signed(dWaist)} cm` : ""}`);
  }
  const next: string[] = [];
  if (train == null || train < 90) next.push("ฝึกให้ครบทุกวันตามโปรแกรม");
  const lift = s.lifts.find((l) => l.to > l.from) ?? s.lifts[0];
  if (lift) next.push(`${lift.name} เป้า ${kg(lift.to + (lift.to >= 60 ? 5 : 2.5))} kg`);
  if (s.mealPhotoDays < 20) next.push("ส่งรูปอาหารอย่างน้อยวันละ 1 มื้อ");
  next.push("ชั่งน้ำหนักตอนเช้าสัปดาห์ละครั้ง");
  return { note: parts.length ? `${firstName} ${parts.join(" ")}`.trim() : "", next: [...new Set(next)].slice(0, 3) };
}
