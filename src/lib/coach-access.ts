import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSwitches } from "@/lib/switches";

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> };

/**
 * May the online coach send this client programs and meal plans, and may the client send form checks? (README 6.68)
 * can_coach_online = client_paid, plus (switch trainer_v2 on) a confirmed connected seat. Before that SQL is run the
 * function doesn't exist: ask client_paid as before. Asked as the signed-in person (the database checks who asks).
 */
export async function canCoachOnline(supabase: Rpc, clientId: string): Promise<boolean> {
  const r = await supabase.rpc("can_coach_online", { p_client: clientId });
  if (!r.error) return r.data === true;
  if (r.error.code === "PGRST202" || r.error.code === "42883" || /could not find the function|does not exist/i.test(r.error.message ?? "")) {
    const old = await supabase.rpc("client_paid", { p_client: clientId });
    return old.data === true;
  }
  return false;
}

/**
 * A client connected to their online coach as the coach's own client (BYO, README 6.68): coaching tools open without a
 * package. Only while the switch trainer_v2 is on; read under RLS (the client sees their own seat, a trainer theirs),
 * so false before that SQL is run. Screens use it next to paidNow(): paid = paidNow(member) || byo.
 */
export async function byoConnected(supabase: SupabaseClient, clientId: string): Promise<boolean> {
  if (!(await getSwitches()).trainer_v2) return false;
  const { count, error } = await supabase.from("trainer_client_seats").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("kind", "connected").eq("status", "active");
  return !error && (count ?? 0) > 0;
}
