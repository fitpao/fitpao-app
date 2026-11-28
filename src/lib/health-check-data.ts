import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { HEALTH_COLS, healthState, healthSummary, type HealthRow } from "@/lib/health-check";

export interface HealthCheckRow { kind: string; by_role: string; by_id: string | null; session_id: string | null; changes: string[]; created_at: string; by?: { full_name: string } | null }
export interface HealthInfo {
  row: (HealthRow & { client_id: string }) | null;
  state: ReturnType<typeof healthState>;
  summary: ReturnType<typeof healthSummary> | null;
  log: HealthCheckRow[];
}

/**
 * Health answers a gym trainer may see before training: only for clients they have a paid pack with (checked here,
 * read with the server key), and only what training needs (PAR-Q+, conditions, medicines the client recorded,
 * injuries, surgery, pregnancy). Emergency contacts, documents and diet stay out.
 */
export async function healthForTrainer(trainerId: string, clientIds: string[]): Promise<Map<string, HealthInfo>> {
  const out = new Map<string, HealthInfo>();
  const ids = [...new Set(clientIds)].filter(Boolean);
  if (!ids.length) return out;
  const db = createAdminClient();
  const { data: packs } = await db.from("session_packs").select("client_id").eq("trainer_id", trainerId).eq("status", "paid").in("client_id", ids);
  const allowed = [...new Set((packs ?? []).map((p) => p.client_id as string))];
  if (!allowed.length) return out;
  const [{ data: rows }, { data: logs }] = await Promise.all([
    db.from("client_intakes").select(HEALTH_COLS).in("client_id", allowed),
    db.from("health_checks").select("client_id, kind, by_role, by_id, session_id, changes, created_at, by:profiles!health_checks_by_id_fkey(full_name)").in("client_id", allowed).order("created_at", { ascending: false }).limit(20 * allowed.length),
  ]);
  for (const id of allowed) {
    const row = ((rows ?? []) as unknown as (HealthRow & { client_id: string })[]).find((r) => r.client_id === id) ?? null;
    const log = ((logs ?? []) as unknown as (HealthCheckRow & { client_id: string })[]).filter((l) => l.client_id === id).slice(0, 20)
      .map((l) => ({ ...l, by: Array.isArray(l.by) ? l.by[0] ?? null : l.by }));
    out.set(id, { row, state: healthState(row), summary: row?.health_done_at ? healthSummary(row) : null, log });
  }
  return out;
}

/** append one line to the client's health history (server key; the table is append-only) */
export async function addHealthCheck(entry: { client_id: string; kind: "done" | "update" | "confirm" | "ask" | "clearance"; by_role: "client" | "trainer"; by_id: string; session_id?: string | null; changes?: string[] }) {
  await createAdminClient().from("health_checks").insert({ ...entry, session_id: entry.session_id ?? null, changes: entry.changes ?? [] });
}
