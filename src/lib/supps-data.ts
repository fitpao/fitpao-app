import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/dates";
import { adherence, suppsFor, type Supplement, type SuppLog } from "@/lib/supps";
import type { HealthContext } from "@/lib/supps";

/** A client's supplements, the last 30 days of ticks and training days (RLS: the client or their coach) */
export async function loadSupps(supabase: SupabaseClient, clientId: string, today: string) {
  const [supps, logs, workouts] = await Promise.all([
    supabase.from("supplements").select("*").eq("client_id", clientId).order("created_at"),
    supabase.from("supplement_logs").select("supplement_id, client_id, log_date, taken_at").eq("client_id", clientId).gte("log_date", addDays(today, -30)),
    supabase.from("workouts").select("scheduled_date").eq("client_id", clientId).eq("is_rest_day", false).gte("scheduled_date", addDays(today, -30)).lte("scheduled_date", addDays(today, 7)),
  ]);
  const list = (supps.data ?? []) as Supplement[];
  const ticks = (logs.data ?? []) as SuppLog[];
  const training = new Set(((workouts.data ?? []) as { scheduled_date: string }[]).map((w) => w.scheduled_date));
  const takenOn = (id: string, date: string) => ticks.some((l) => l.supplement_id === id && l.log_date === date);
  const todayItems = suppsFor(list, today, training.has(today)).map((s) => ({ id: s.id, name: s.name, dose: s.dose, timing: s.timing, note: s.note, taken: takenOn(s.id, today) }));
  const withAdherence = (includeToday: boolean) => list.map((s) => ({ ...s, week: adherence(s, ticks, training, today, includeToday) }));
  return { list, ticks, training, todayItems, withAdherence };
}

export async function loadHealthContext(supabase: SupabaseClient, clientId: string): Promise<HealthContext | null> {
  const { data } = await supabase
    .from("client_intakes")
    .select("condition_tags, conditions, medications, parq, allergies, diet, pregnant")
    .eq("client_id", clientId)
    .maybeSingle();
  if (!data) return null;
  return {
    conditionTags: data.condition_tags ?? [], conditions: data.conditions ?? "", medications: data.medications ?? "",
    parq: data.parq ?? [], allergies: data.allergies ?? [], diet: data.diet ?? "omni", pregnant: !!data.pregnant,
  };
}
