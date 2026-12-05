import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import { seatError } from "@/lib/trainer-v2";

/**
 * Seats and origins (README 6.68), written with the server key after the caller checked who is who. Only while the
 * switch trainer_v2 is on. The database takes the seat under a lock (take_seat) and says when the plan is full.
 */
export type SeatResult = { ok: true; status: "active" | "reserved" } | { ok: false; error: string };
const ATTRIBUTION_DAYS = 90;

/** where a pair came from, decided once by the server's rule (never from the browser); an existing origin is kept */
export async function ensureOrigin(trainerId: string, clientId: string, via: "invite_code" | "coach_invite"): Promise<string> {
  const db = createAdminClient();
  const { data: had } = await db.from("trainer_client_origins").select("origin").eq("trainer_id", trainerId).eq("client_id", clientId).maybeSingle();
  if (had) return had.origin as string;
  // a purchase found through the platform (a ที่ยิม pack) in the attribution window: the admin decides, not the invite
  const since = new Date(Date.now() - ATTRIBUTION_DAYS * 86_400_000).toISOString();
  const { count } = await db.from("session_packs").select("id", { count: "exact", head: true }).eq("trainer_id", trainerId).eq("client_id", clientId).eq("status", "paid").gte("paid_at", since);
  const origin = count ? "review" : "byo";
  const evidence = { via, at: new Date().toISOString(), marketplace_purchase_in_window: !!count };
  const { error } = await db.from("trainer_client_origins").insert({ trainer_id: trainerId, client_id: clientId, origin, evidence });
  if (!error) await db.from("trainer_client_origin_events").insert({ trainer_id: trainerId, client_id: clientId, kind: "invite", origin, detail: evidence });
  const { data: now } = await db.from("trainer_client_origins").select("origin").eq("trainer_id", trainerId).eq("client_id", clientId).maybeSingle();
  return (now?.origin as string) ?? origin;
}

export async function takeSeat(trainerId: string, clientId: string, kind: "roster" | "connected"): Promise<SeatResult> {
  const { data, error } = await createAdminClient().rpc("take_seat", { p_trainer: trainerId, p_client: clientId, p_kind: kind });
  if (error) return { ok: false, error: seatError(error.message) ?? "จองที่นั่งไม่สำเร็จ ลองอีกครั้ง" };
  return { ok: true, status: (data as { status: "active" | "reserved" }).status };
}

/**
 * The client joined with the coach's invite code: typing the code is the client's own confirmation, so the pair gets a
 * connected seat at once (online clients use the online quota only; onsite places are for สมาชิกของฉัน) (if the plan has room). Never blocks the join itself: without a
 * seat the client goes on as before (buys a package). Returns a line for the client, or null.
 */
export async function connectOnJoin(clientId: string): Promise<string | null> {
  if (!(await getSwitches()).trainer_v2) return null;
  const db = createAdminClient();
  const { data: rel } = await db.from("coaching_relationships").select("trainer_id").eq("client_id", clientId).eq("status", "active").maybeSingle();
  if (!rel) return null;
  const t = rel.trainer_id as string;
  const origin = await ensureOrigin(t, clientId, "invite_code");
  if (origin !== "byo") return null;
  const c = await takeSeat(t, clientId, "connected");
  if (!c.ok) return "ที่นั่งลูกค้าเชื่อมแอปของโค้ชเต็มแล้ว เลือกแพ็กเกจเพื่อเริ่มเทรนออนไลน์ หรือรอโค้ชเพิ่มที่นั่ง";
  if (c.status === "reserved") await db.rpc("confirm_seat", { p_trainer: t, p_client: clientId });
  return "เชื่อมแอปกับโค้ชแล้ว เริ่มรับโปรแกรมและแผนอาหารได้เลย";
}
