// Loads one day of online coaching for /client/online (README 6.40). RLS: the client's own rows.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, toLocalISODate, todayISO, weekDates } from "@/lib/dates";
import { one } from "@/lib/one";
import { loadSupps } from "@/lib/supps-data";
import { dayScore, onlineDay, type DayInput, type DayWorkout } from "@/lib/online-day";
import { suppsFor } from "@/lib/supps";
import { weekStates } from "@/lib/week";
import type { Meal, MealPlan } from "@/types/db";

type WRow = {
  id: string; title: string; notes: string | null; is_rest_day: boolean;
  workout_exercises: { id: string; name: string; sets: number; reps: string; weight_kg: number | null; position: number; set_logs: { set_number: number; reps: number | null; weight_kg: number | null }[] }[];
  workout_checkins: { completed_at: string; rating: number | null; client_note: string | null } | { completed_at: string; rating: number | null; client_note: string | null }[] | null;
};

export async function loadOnlineDay(supabase: SupabaseClient, clientId: string, date: string, relationshipId: string | null) {
  // timestamps: a window a day wide on each side, then kept to the local day (the app's time zone)
  const from = `${addDays(date, -1)}T00:00:00Z`, to = `${addDays(date, 2)}T00:00:00Z`;
  const [w, mealsRes, planRes, logsRes, supps, bodyRes, formsRes, msgsRes] = await Promise.all([
    supabase.from("workouts")
      .select("id, title, notes, is_rest_day, position, workout_exercises(id, name, sets, reps, weight_kg, position, set_logs(set_number, reps, weight_kg)), workout_checkins(completed_at, rating, client_note)")
      .eq("client_id", clientId).eq("scheduled_date", date).order("position").order("position", { referencedTable: "workout_exercises" }),
    supabase.from("meals").select("*").eq("client_id", clientId).eq("scheduled_date", date),
    supabase.from("meal_plans").select("*").eq("client_id", clientId).lte("start_date", date).gte("end_date", date).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("meal_logs").select("id, meal_id, created_at, client_note, trainer_feedback").eq("client_id", clientId).eq("log_date", date),
    loadSupps(supabase, clientId, date),
    supabase.from("body_logs").select("weight_kg, body_fat_pct").eq("client_id", clientId).eq("log_date", date).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("form_checks").select("exercise_name, status, score, created_at").eq("client_id", clientId).gte("created_at", from).lt("created_at", to),
    relationshipId
      ? supabase.from("messages").select("sender_id, created_at").eq("relationship_id", relationshipId).gte("created_at", from).lt("created_at", to).limit(500)
      : Promise.resolve({ data: [] as { sender_id: string; created_at: string }[] }),
  ]);
  const plan = planRes.data as MealPlan | null;
  const workouts: DayWorkout[] = ((w.data ?? []) as unknown as WRow[]).map((r) => ({
    id: r.id, title: r.title, notes: r.notes, is_rest_day: r.is_rest_day, checkin: one(r.workout_checkins) ?? null,
    exercises: r.workout_exercises.map((e) => ({
      id: e.id, name: e.name, sets: e.sets, reps: e.reps, weight_kg: e.weight_kg, position: e.position,
      logged: new Set(e.set_logs.filter((l) => l.set_number <= e.sets && (l.reps != null || l.weight_kg != null)).map((l) => l.set_number)).size,
    })),
  }));
  const tick = new Map(supps.ticks.filter((t) => t.log_date === date).map((t) => [t.supplement_id, t.taken_at]));
  const msgs = ((msgsRes.data ?? []) as { sender_id: string; created_at: string }[]).filter((m) => toLocalISODate(m.created_at) === date);
  const input: DayInput = {
    date,
    workouts,
    meals: ((mealsRes.data ?? []) as Meal[]).filter((m) => !plan || m.meal_plan_id === plan.id),
    logs: (logsRes.data ?? []) as DayInput["logs"],
    target: plan ? { kcal: plan.target_calories, p: plan.target_protein_g, c: plan.target_carbs_g, f: plan.target_fat_g } : null,
    supps: supps.todayItems.map((s) => ({ id: s.id, name: s.name, dose: s.dose, timing: s.timing, taken_at: s.taken ? tick.get(s.id) ?? null : null })),
    body: bodyRes.data as DayInput["body"],
    forms: ((formsRes.data ?? []) as DayInput["forms"]).filter((f) => toLocalISODate(f.created_at) === date),
    sent: msgs.filter((m) => m.sender_id === clientId).map((m) => m.created_at),
    replies: msgs.filter((m) => m.sender_id !== clientId).length,
  };
  return { day: onlineDay(input), checklist: supps.todayItems, plan, marks: await weekMarks(supabase, clientId, date, supps) };
}

/** this week's training days for ฝึกสัปดาห์นี้ (README 6.42): done / missed / today / to come / rest per day, จ–อา */
export async function loadWeekTrain(supabase: SupabaseClient, clientId: string, today: string) {
  const week = weekDates(today);
  const { data } = await supabase.from("workouts").select("scheduled_date, is_rest_day, workout_checkins(workout_id)").eq("client_id", clientId).gte("scheduled_date", week[0]).lte("scheduled_date", week[6]);
  const ws = (data ?? []) as unknown as { scheduled_date: string; is_rest_day: boolean; workout_checkins: unknown }[];
  return weekStates(week, today, ws.map((w) => ({ scheduled_date: w.scheduled_date, is_rest_day: w.is_rest_day, done: !!one(w.workout_checkins as never) })));
}

export type DayMark = "done" | "planned" | "rest" | "missed";
/** the week's dots: green = all planned done, blue = some or still to come, red = a past day with nothing done, grey = rest */
async function weekMarks(supabase: SupabaseClient, clientId: string, date: string, supps: Awaited<ReturnType<typeof loadSupps>>) {
  const week = weekDates(date);
  const today = todayISO();
  const [w, m, l] = await Promise.all([
    supabase.from("workouts").select("scheduled_date, is_rest_day, workout_checkins(workout_id)").eq("client_id", clientId).gte("scheduled_date", week[0]).lte("scheduled_date", week[6]),
    supabase.from("meals").select("id, scheduled_date").eq("client_id", clientId).gte("scheduled_date", week[0]).lte("scheduled_date", week[6]),
    supabase.from("meal_logs").select("meal_id, log_date").eq("client_id", clientId).gte("log_date", week[0]).lte("log_date", week[6]),
  ]);
  const ws = (w.data ?? []) as unknown as { scheduled_date: string; is_rest_day: boolean; workout_checkins: unknown }[];
  const ms = (m.data ?? []) as { id: string; scheduled_date: string }[];
  const ls = (l.data ?? []) as { meal_id: string | null; log_date: string }[];
  const out: Record<string, DayMark | undefined> = {};
  for (const d of week) {
    const train = ws.find((x) => x.scheduled_date === d && !x.is_rest_day);
    const meals = ms.filter((x) => x.scheduled_date === d);
    const due = suppsFor(supps.list, d, supps.training.has(d));
    const s = dayScore({
      train: train ? { done: !!one(train.workout_checkins as never) } : null,
      meals: { planned: meals.length, sent: meals.filter((x) => ls.some((y) => y.meal_id === x.id)).length },
      supps: { due: due.length, taken: due.filter((x) => supps.ticks.some((t) => t.supplement_id === x.id && t.log_date === d)).length },
    });
    if (!s.total) out[d] = ws.some((x) => x.scheduled_date === d && x.is_rest_day) ? "rest" : undefined;
    else if (d > today) out[d] = "planned";
    else if (s.done === s.total) out[d] = "done";
    else out[d] = !s.done && d < today ? "missed" : "planned";
  }
  return out;
}
