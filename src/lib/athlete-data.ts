import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/dates";
import { signedUrlMap } from "@/lib/storage";
import { athleteAlerts, type BpLog, type LabResult, type MedEntry, type MedNote, type Sex } from "@/lib/athlete";

/** Everything on the athlete health page for one client (RLS: the client or their coach) */
export async function loadAthlete(supabase: SupabaseClient, clientId: string, today: string) {
  const [labs, bps, meds, notes, intake] = await Promise.all([
    supabase.from("lab_results").select("*").eq("client_id", clientId).order("test_date"),
    supabase.from("bp_logs").select("*").eq("client_id", clientId).gte("measured_at", `${addDays(today, -90)}T00:00:00+07:00`).order("measured_at"),
    supabase.from("med_entries").select("*").eq("client_id", clientId).order("start_date", { ascending: false }),
    supabase.from("med_notes").select("*").eq("client_id", clientId).order("created_at"),
    supabase.from("client_intakes").select("sex").eq("client_id", clientId).maybeSingle(),
  ]);
  const labRows = (labs.data ?? []) as LabResult[];
  const bpRows = (bps.data ?? []) as BpLog[];
  const sex: Sex = (intake.data?.sex as Sex | null) ?? "male";
  const fileUrls = await signedUrlMap(supabase, "medical-docs", labRows.map((l) => l.file_path).filter((p): p is string => !!p));
  const noteRows = (notes.data ?? []) as MedNote[];
  return {
    labs: labRows, bps: bpRows, meds: (meds.data ?? []) as MedEntry[], notes: noteRows, sex, fileUrls,
    alerts: athleteAlerts(labRows, bpRows, sex, today),
    openAsks: noteRows.filter((n) => n.ask && !n.resolved_at).length,
  };
}
