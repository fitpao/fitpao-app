import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, startOfWeek } from "@/lib/dates";
import { membershipFrom, PAID_STATUSES, type Membership, type SubscriptionWithPackage } from "@/lib/subscription";
import { snapshot, type MonitorIntake, type MonitorWorkout, type Snapshot } from "@/lib/monitor";
import { one } from "@/lib/one";
import type { LabResult } from "@/lib/athlete";
import { athleteEnabled } from "@/lib/switches";

export interface ClientRel { id: string; client_id: string; started_at: string }
export interface ActivityEvent { clientId: string; at: string; text: string; detail?: string }

const INTAKE_COLS =
  "client_id, status, health_done_at, goal, sex, age, height_cm, condition_tags, conditions, medications, pregnant, injuries, allergies, allergy_other, diet, dislikes";
const NONE = ["00000000-0000-0000-0000-000000000000"];
const tsDaysAgo = (today: string, n: number) => `${addDays(today, -n)}T00:00:00+07:00`;

/** Everything the monitoring snapshot needs, for many clients in a handful of queries (RLS limits rows to the coach's own clients) */
export async function loadMonitoring(supabase: SupabaseClient, trainerId: string, rels: ClientRel[], today: string) {
  const ids = rels.length ? rels.map((r) => r.client_id) : NONE;
  const relIds = rels.length ? rels.map((r) => r.id) : NONE;
  const nextSun = addDays(startOfWeek(today), 13);
  const since14 = tsDaysAgo(today, 14);

  const [subs, intakes, workouts, ahead, plans, meals, forms, msgs, body, reports, snoozes] = await Promise.all([
    supabase.from("subscriptions").select("*, package:packages(*)").in("client_id", ids).in("status", PAID_STATUSES),
    supabase.from("client_intakes").select(INTAKE_COLS).in("client_id", ids),
    supabase
      .from("workouts")
      .select("id, client_id, scheduled_date, title, is_rest_day, workout_exercises(count), workout_checkins(completed_at, rating, client_note)")
      .in("client_id", ids)
      .gte("scheduled_date", addDays(today, -14))
      .lte("scheduled_date", nextSun),
    supabase.from("workouts").select("client_id, scheduled_date").in("client_id", ids).gte("scheduled_date", today).order("scheduled_date", { ascending: false }),
    supabase.from("meal_plans").select("client_id, start_date, end_date, target_calories").in("client_id", ids).gte("end_date", today).lte("start_date", addDays(today, 7)),
    supabase.from("meal_logs").select("client_id, log_date, created_at, feedback_at").in("client_id", ids).or(`feedback_at.is.null,log_date.gte.${addDays(today, -13)}`),
    supabase.from("form_checks").select("id, client_id, exercise_name, status, created_at").in("client_id", ids).or(`status.eq.pending,created_at.gte.${since14}`).order("created_at"),
    supabase.from("messages").select("relationship_id, body, created_at, read_at").in("relationship_id", relIds).neq("sender_id", trainerId).or(`read_at.is.null,created_at.gte.${since14}`),
    supabase.from("body_logs").select("client_id, log_date, weight_kg, created_at").in("client_id", ids).order("log_date"),
    supabase.from("progress_reports").select("client_id, created_at").in("client_id", ids).order("created_at", { ascending: false }),
    supabase.from("flag_snoozes").select("client_id, kind, until").eq("trainer_id", trainerId).gte("until", today),
  ]);

  const members = new Map<string, Membership>();
  for (const id of ids) members.set(id, membershipFrom(((subs.data ?? []) as SubscriptionWithPackage[]).filter((s) => s.client_id === id)));
  const athleteOn = await athleteEnabled();
  const athleteIds = athleteOn ? ids.filter((id) => members.get(id)?.current?.package?.tier === "athlete") : [];
  const [labs, bps] = athleteIds.length
    ? await Promise.all([
        supabase.from("lab_results").select("*").in("client_id", athleteIds).order("test_date"),
        supabase.from("bp_logs").select("client_id, measured_at, sys, dia").in("client_id", athleteIds).gte("measured_at", tsDaysAgo(today, 30)),
      ])
    : [{ data: [] }, { data: [] }];

  type W = { id: string; client_id: string; scheduled_date: string; title: string; is_rest_day: boolean; workout_exercises: { count: number }[]; workout_checkins: MonitorWorkout["checkin"] | MonitorWorkout["checkin"][] };
  const ws = (workouts.data ?? []) as W[];
  const lastPlanned = new Map<string, string>();
  for (const w of (ahead.data ?? []) as { client_id: string; scheduled_date: string }[]) if (!lastPlanned.has(w.client_id)) lastPlanned.set(w.client_id, w.scheduled_date);
  const relOf = new Map(rels.map((r) => [r.id, r.client_id]));
  const events: ActivityEvent[] = [];
  const since7 = addDays(today, -6);

  const snapshots = new Map<string, Snapshot>();
  for (const rel of rels) {
    const id = rel.client_id;
    const mine = ws.filter((w) => w.client_id === id).map((w): MonitorWorkout => ({
      id: w.id, scheduled_date: w.scheduled_date, title: w.title, is_rest_day: w.is_rest_day,
      exercises: w.workout_exercises?.[0]?.count ?? 0, checkin: one(w.workout_checkins) ?? null,
    }));
    const myPlans = ((plans.data ?? []) as { client_id: string; start_date: string; end_date: string; target_calories: number | null }[]).filter((p) => p.client_id === id);
    const planToday = myPlans.find((p) => p.start_date <= today && p.end_date >= today) ?? null;
    const myMeals = ((meals.data ?? []) as { client_id: string; log_date: string; created_at: string; feedback_at: string | null }[]).filter((m) => m.client_id === id);
    const myForms = ((forms.data ?? []) as { id: string; client_id: string; exercise_name: string; status: string; created_at: string }[]).filter((f) => f.client_id === id);
    const pending = myForms.filter((f) => f.status === "pending");
    const myMsgs = ((msgs.data ?? []) as { relationship_id: string; body: string | null; created_at: string; read_at: string | null }[]).filter((m) => relOf.get(m.relationship_id) === id);
    const myBody = ((body.data ?? []) as { client_id: string; log_date: string; weight_kg: number; created_at: string }[]).filter((b) => b.client_id === id);
    const lastReport = ((reports.data ?? []) as { client_id: string; created_at: string }[]).find((r) => r.client_id === id)?.created_at ?? null;

    for (const w of mine) if (w.checkin) events.push({ clientId: id, at: w.checkin.completed_at, text: `ฝึก ${w.title || "Workout"} เสร็จ`, detail: w.checkin.client_note ?? undefined });
    for (const m of myMeals) if (m.log_date >= since7) events.push({ clientId: id, at: m.created_at, text: "ส่งรูปอาหาร" });
    for (const m of myMsgs) events.push({ clientId: id, at: m.created_at, text: "ส่งข้อความ", detail: m.body ?? "รูปภาพ" });
    for (const b of myBody) if (b.log_date >= since7) events.push({ clientId: id, at: b.created_at, text: `บันทึกน้ำหนัก ${Number(b.weight_kg)} kg` });
    for (const f of myForms) events.push({ clientId: id, at: f.created_at, text: `ส่งคลิป ${f.exercise_name}` });

    snapshots.set(
      id,
      snapshot({
        clientId: id, today, startedAt: rel.started_at, member: members.get(id)!,
        intake: (((intakes.data ?? []) as (MonitorIntake & { client_id: string })[]).find((x) => x.client_id === id) ?? null),
        workouts: mine, lastPlanned: lastPlanned.get(id) ?? null,
        mealPlanToday: planToday, mealPlanSoon: myPlans.some((p) => p.start_date > today),
        mealPhotos7: myMeals.filter((m) => m.log_date >= since7).length, mealPhotosToReview: myMeals.filter((m) => !m.feedback_at).length,
        pendingClipId: pending[0]?.id ?? null, pendingClips: pending.length,
        unread: myMsgs.filter((m) => !m.read_at).length,
        body: myBody, lastReportAt: lastReport,
        labs: ((labs.data ?? []) as LabResult[]).filter((l) => l.client_id === id),
        bps: ((bps.data ?? []) as { client_id: string; measured_at: string; sys: number; dia: number }[]).filter((b) => b.client_id === id),
        snoozed: new Set(((snoozes.data ?? []) as { client_id: string; kind: string }[]).filter((z) => z.client_id === id).map((z) => z.kind)),
        athleteOn,
        activity: [
          ...mine.filter((w) => w.checkin).map((w) => w.checkin!.completed_at),
          ...myMeals.map((m) => m.created_at), ...myMsgs.map((m) => m.created_at), ...myBody.map((b) => b.created_at), ...myForms.map((f) => f.created_at),
        ],
      }),
    );
  }
  events.sort((a, b) => b.at.localeCompare(a.at));
  return { snapshots, members, events };
}
