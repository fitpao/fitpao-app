import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayISO } from "@/lib/dates";
import { trainerAccess, type GymOrder, type TrainerPolicy } from "@/lib/gym";
import { USES_SESSION, type SessionStatus, type Slot } from "@/lib/onsite";

export interface OnsiteProfile {
  trainer_id: string; headline: string | null; about: string | null; specialties: string[]; listed: boolean;
  own_rate: number | null; own_trial: number | null; admin_rate: number | null; admin_trial: number | null; admin_note: string | null;
  /** เหมารายเดือน a month (README 6.34; missing before that SQL is run) */ own_monthly?: number | null; admin_monthly?: number | null;
  id_status: "none" | "pending" | "verified" | "rejected"; id_legal_name: string | null; id_files: string[]; id_note: string | null; id_checked_at: string | null;
  mobile_on: boolean; mobile_area: string | null; mobile_lat: number | null; mobile_lng: number | null; mobile_radius_km: number | null; mobile_fee_satang: number | null;
  /** what the client gets ready for every session (README 6.59; null = the app's list) */ prep?: string[] | null;
}
/** the trainer's เทรนนอกยิม service, if on */
export const mobileOf = (p: OnsiteProfile | null) =>
  p?.mobile_on && p.mobile_lat != null && p.mobile_lng != null && p.mobile_radius_km != null
    ? { area: p.mobile_area, lat: p.mobile_lat, lng: p.mobile_lng, radiusKm: p.mobile_radius_km, fee: p.mobile_fee_satang ?? 0 }
    : null;
export interface GymBrief { id: string; name: string; area: string | null; partner: boolean; trainer_policy: TrainerPolicy; /** the gym's day pass (README 6.39) */ venue_fee_satang: number; open_hours: string | null; paused?: boolean }

export async function onsiteProfile(trainerId: string): Promise<OnsiteProfile | null> {
  const { data } = await createAdminClient().from("onsite_profiles").select("*").eq("trainer_id", trainerId).maybeSingle();
  return data ? ({ ...(data as OnsiteProfile), specialties: data.specialties ?? [], id_files: data.id_files ?? [] }) : null;
}

export async function trainerSlots(trainerId: string): Promise<Slot[]> {
  const { data } = await createAdminClient().from("trainer_slots").select("gym_id, dow, start_min, end_min").eq("trainer_id", trainerId).order("dow").order("start_min");
  return (data ?? []) as Slot[];
}

export async function activeGyms(): Promise<GymBrief[]> {
  const { data } = await createAdminClient().from("gyms").select("id, name, area, partner, trainer_policy, venue_fee_satang, open_hours").eq("status", "active").order("name");
  return (data ?? []) as GymBrief[];
}

/** the trainer's gym passes/memberships (for "may I bring clients here on that day?") */
export async function trainerGymOrders(trainerId: string) {
  const { data } = await createAdminClient().from("gym_orders").select("gym_id, kind, status, starts_on, ends_on").eq("buyer_id", trainerId).eq("status", "paid").gte("ends_on", todayISO());
  return (data ?? []) as (Pick<GymOrder, "kind" | "status" | "starts_on" | "ends_on"> & { gym_id: string })[];
}
/** the gyms that count this trainer as their own (เทรนเนอร์ประจำยิม, README 6.39); empty before the SQL is run */
export async function trainerStaffGyms(trainerId: string): Promise<Set<string>> {
  const { data, error } = await createAdminClient().from("gym_trainers").select("gym_id").eq("trainer_id", trainerId);
  return new Set(error ? [] : (data ?? []).map((r) => r.gym_id as string));
}
export const accessOn = (gym: Pick<GymBrief, "partner" | "trainer_policy" | "id" | "venue_fee_satang">, orders: Awaited<ReturnType<typeof trainerGymOrders>>, date: string, staff?: Set<string>) =>
  trainerAccess(gym, orders.filter((o) => o.gym_id === gym.id), date, !!staff?.has(gym.id));

/** start times of a trainer's or client's sessions that block the hour (booked or done) */
export async function busyStarts(ids: { trainer?: string; client?: string }): Promise<number[]> {
  let q = createAdminClient().from("onsite_sessions").select("starts_at").in("status", ["booked", "done"]).gte("starts_at", new Date(Date.now() - 2 * 3600_000).toISOString());
  if (ids.trainer && ids.client) q = q.or(`trainer_id.eq.${ids.trainer},client_id.eq.${ids.client}`);
  else if (ids.trainer) q = q.eq("trainer_id", ids.trainer);
  else if (ids.client) q = q.eq("client_id", ids.client);
  const { data } = await q;
  return (data ?? []).map((r) => Date.parse(r.starts_at as string));
}

export interface PackRow {
  id: string; client_id: string; trainer_id: string; gym_id: string; kind: string; sessions: number; price_satang: number; venue_fee_satang: number; total_satang: number;
  status: string; refunded_sessions: number; paid_at: string | null; expires_on: string | null; fee_pct: number | null; hold_days: number | null;
  client: { id: string; full_name: string } | null; trainer: { id: string; full_name: string } | null; gym: GymBrief | null; used: number;
  mode: "gym" | "mobile"; travel_fee_satang: number; place_label: string | null; place_address: string | null;
}
export interface SessionRow {
  id: string; pack_id: string; client_id: string; trainer_id: string; gym_id: string; starts_at: string; status: SessionStatus; trainer_late: boolean;
  checked_in_at: string | null; reported_at: string | null; disputed_at: string | null; dispute_note: string | null; resolved_at: string | null; resolution_note: string | null; trainer_note: string | null;
  /** what was done, written by the trainer after the session (README 6.45; null before that SQL is run) */
  log?: import("@/lib/session-log").LogEx[] | null;
  /** getting ready (README 6.59; empty before that SQL is run): this session's asks, the client's ticks, the trainer's list for every session */
  prep_extra?: string[] | null; prep_done?: string[] | null; prep_base?: string[] | null;
  client: { id: string; full_name: string } | null; trainer: { id: string; full_name: string } | null; gym: { id: string; name: string; area?: string | null; maps_url?: string | null; open_hours?: string | null } | null;
  pack: { mode: "gym" | "mobile"; place_label: string | null; place_address: string | null } | null;
}
const one = <T,>(v: T | T[] | null | undefined) => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;
const PACK_COLS = "id, client_id, trainer_id, gym_id, mode, travel_fee_satang, place_label, place_address, kind, sessions, price_satang, venue_fee_satang, total_satang, status, refunded_sessions, paid_at, expires_on, fee_pct, hold_days, client:profiles!session_packs_client_id_fkey(id, full_name), trainer:profiles!session_packs_trainer_id_fkey(id, full_name), gym:gyms(id, name, area, partner, trainer_policy, venue_fee_satang, open_hours)";
const SESSION_COLS = "id, pack_id, client_id, trainer_id, gym_id, starts_at, status, trainer_late, checked_in_at, reported_at, disputed_at, dispute_note, resolved_at, resolution_note, trainer_note, log, prep_extra, prep_done, client:profiles!onsite_sessions_client_id_fkey(id, full_name), trainer:profiles!onsite_sessions_trainer_id_fkey(id, full_name), gym:gyms(id, name, area, maps_url, open_hours), pack:session_packs(mode, place_label, place_address)";

/** paid packs (newest first) with how many sessions each has used, for a client or a trainer */
export async function packsOf(who: { client?: string; trainer?: string }): Promise<PackRow[]> {
  const db = createAdminClient();
  let q = db.from("session_packs").select(PACK_COLS).eq("status", "paid").order("paid_at", { ascending: false }).limit(100);
  q = who.client ? q.eq("client_id", who.client) : q.eq("trainer_id", who.trainer!);
  const { data } = await q;
  const packs = (data ?? []) as unknown as PackRow[];
  const ids = packs.map((k) => k.id);
  const { data: uses } = ids.length ? await db.from("onsite_sessions").select("pack_id").in("pack_id", ids).in("status", USES_SESSION) : { data: [] };
  return packs.map((k) => ({ ...k, client: one(k.client), trainer: one(k.trainer), gym: one(k.gym), used: (uses ?? []).filter((u) => u.pack_id === k.id).length }));
}

/** sessions from `fromIso` on (or the latest ones), for a client or a trainer */
// before 20261209010000_care_tools.sql / 20261216000000_session_prep.sql are run those columns don't exist: read
// without them rather than show nothing
const NO_PREP = SESSION_COLS.replace("log, prep_extra, prep_done,", "log,");
const NO_LOG = NO_PREP.replace("trainer_note, log,", "trainer_note,");
const missingCol = (e: { message?: string } | null, name: RegExp) => !!e && name.test(e.message ?? "") && /column|does not exist/.test(e.message ?? "");

async function readSessions<T>(run: (cols: string) => PromiseLike<{ data: T | null; error: { message?: string } | null }>) {
  let res = await run(SESSION_COLS);
  if (missingCol(res.error, /prep_/)) res = await run(NO_PREP);
  if (missingCol(res.error, /log/)) res = await run(NO_LOG);
  return res.data;
}

/** each session gets its trainer's own list (onsite_profiles.prep) */
async function withPrepBase(rows: SessionRow[]): Promise<SessionRow[]> {
  const ids = [...new Set(rows.map((r) => r.trainer_id))];
  if (!ids.length) return rows;
  const { data, error } = await createAdminClient().from("onsite_profiles").select("trainer_id, prep").in("trainer_id", ids);
  if (error) return rows;
  const by = new Map((data ?? []).map((r) => [r.trainer_id as string, (r.prep as string[] | null) ?? null]));
  return rows.map((r) => ({ ...r, prep_base: by.get(r.trainer_id) ?? null }));
}

export async function sessionsOf(who: { client?: string; trainer?: string }, fromIso?: string, limit = 60): Promise<SessionRow[]> {
  const data = await readSessions((cols) => {
    let q = createAdminClient().from("onsite_sessions").select(cols).order("starts_at", { ascending: !!fromIso }).limit(limit);
    q = who.client ? q.eq("client_id", who.client) : q.eq("trainer_id", who.trainer!);
    if (fromIso) q = q.gte("starts_at", fromIso);
    return q;
  });
  return withPrepBase(((data ?? []) as unknown as SessionRow[]).map((s) => ({ ...s, client: one(s.client), trainer: one(s.trainer), gym: one(s.gym), pack: one(s.pack) })));
}

export async function sessionById(id: string): Promise<SessionRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const data = await readSessions((cols) => createAdminClient().from("onsite_sessions").select(cols).eq("id", id).maybeSingle());
  if (!data) return null;
  const s = data as unknown as SessionRow;
  const [row] = await withPrepBase([{ ...s, client: one(s.client), trainer: one(s.trainer), gym: one(s.gym), pack: one(s.pack) }]);
  return row;
}

/** what still stops a trainer from selling onsite packs */
export function readiness(p: OnsiteProfile | null, slots: Slot[]) {
  const steps = [
    { key: "verify", done: p?.id_status === "verified", label: p?.id_status === "pending" ? "ยืนยันตัวตน: รอแอดมินตรวจ" : p?.id_status === "rejected" ? "ยืนยันตัวตน: ส่งใหม่" : "ยืนยันตัวตน (บัตรประชาชน + เซลฟี่)", href: "/trainer/onsite/verify" },
    { key: "hours", done: slots.length > 0, label: "เลือกยิม (หรือรับเทรนนอกยิม) และเวลาสอน", href: "/trainer/onsite/setup#gyms" },
    { key: "profile", done: !!p?.headline, label: "ข้อความแนะนำตัวและราคา", href: "/trainer/onsite/setup" },
  ];
  // the profile text is recommended, not required
  return { steps, ready: steps.filter((s) => s.key !== "profile").every((s) => s.done) };
}

/**
 * A trainer's own price for each pack (README 6.37): key ("p10", "m3") → price and where it came from. Empty before
 * 20261206000000_plan_prices.sql is run. Use effectivePlans() for what clients pay (own prices need the rank).
 */
export async function planPricesOf(trainerIds: string | string[]): Promise<Map<string, Map<string, { price: number; source: "admin" | "own" }>>> {
  const ids = Array.isArray(trainerIds) ? trainerIds : [trainerIds];
  const out = new Map<string, Map<string, { price: number; source: "admin" | "own" }>>();
  if (!ids.length) return out;
  const { data, error } = await createAdminClient().from("onsite_plan_prices").select("trainer_id, plan, price_satang, source").in("trainer_id", ids);
  if (error) return out;
  for (const r of (data ?? []) as { trainer_id: string; plan: string; price_satang: number; source: "admin" | "own" }[]) {
    if (!out.has(r.trainer_id)) out.set(r.trainer_id, new Map());
    out.get(r.trainer_id)!.set(r.plan, { price: r.price_satang, source: r.source });
  }
  return out;
}
