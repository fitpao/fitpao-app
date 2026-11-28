// Who plans the meals and supplements (README 6.43): the database decides (meal_planner_of / can_plan_meals); this
// reads its summary for both sides and words it.
import type { SupabaseClient } from "@supabase/supabase-js";

export type PlannerSide = "online" | "gym";
export interface PlannerState {
  planner: { id: string; name: string; side: PlannerSide | null; chosen: boolean } | null;
  pending: { id: string; trainer_id: string; name: string; side: PlannerSide | null } | null;
  choices: { id: string; name: string; side: PlannerSide }[];
}
export const SIDE_LABEL: Record<PlannerSide, string> = { online: "เทรนออนไลน์", gym: "เทรนที่ยิม" };
export const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/** the summary, or null when the caller doesn't look after this client */
export async function loadPlannerState(supabase: SupabaseClient, clientId: string): Promise<PlannerState | null> {
  const { data, error } = await supabase.rpc("meal_planner_state", { p_client: clientId });
  if (error || !data) return null;
  return data as PlannerState;
}

/** what the trainer reads on a client's meals when someone else plans (null: they plan, or nothing to say) */
export function readOnlyNote(s: PlannerState | null, me: string, clientName: string): string | null {
  if (!s?.planner || s.planner.id === me || !s.choices.some((c) => c.id === me)) return null;
  const who = firstName(clientName);
  const side = s.planner.side ? ` (${SIDE_LABEL[s.planner.side]})` : "";
  return `${s.planner.chosen ? `${who}เลือกให้` : "ตอนนี้"}${s.planner.name}${side} วางแผนอาหารและอาหารเสริม คุณดูได้อย่างเดียว ถ้า${who}อยากให้คุณวางแผน ${who}กด “ขอให้…วางแผนแทน” ในหน้าแผนอาหารของ${who} แล้วคุณกดรับ`;
}
