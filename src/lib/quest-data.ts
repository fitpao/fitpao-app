import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bangkok } from "@/lib/onsite";
import { todayISO } from "@/lib/dates";
import { gymBoard, noFacts, type Facts, type Quest, type SessionFact, type VisitStatus } from "@/lib/quests";
import type { SessionStatus } from "@/lib/onsite";
import { shortName } from "@/lib/reviews";

/** Quests as the server reads them (people read only their own rows directly; boards are built here). */
export interface Player { client_id: string; playing: boolean; nickname: string; board: boolean; friend_code: string }
export interface CheckinGym { id: string; name: string; area: string | null; lat: number; lng: number; partner: boolean }

const QUEST_COLS = "id, code, kind, title, description, metric, target, period, xp, gym_id, reward_kind, reward_label, active, partner_id, reward_voucher_id";
const one = <T,>(v: T | T[] | null | undefined) => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;

export async function questPlayer(clientId: string): Promise<Player | null> {
  const { data } = await createAdminClient().from("quest_players").select("client_id, playing, nickname, board, friend_code").eq("client_id", clientId).maybeSingle();
  return (data as Player | null) ?? null;
}

/** everything XP and quests are worked out from, for several clients at once */
export async function loadFacts(ids: string[]): Promise<Map<string, Facts>> {
  const out = new Map<string, Facts>(ids.map((id) => [id, noFacts()]));
  if (!ids.length) return out;
  const db = createAdminClient();
  const [visits, sessions, workouts, claims, tests] = await Promise.all([
    db.from("gym_visits").select("id, client_id, gym_id, at, day, method, status, distance_m").in("client_id", ids).neq("status", "void").order("at").limit(10000),
    db.from("onsite_sessions").select("id, client_id, gym_id, starts_at, checked_in_at, status").in("client_id", ids).in("status", ["done", "no_show_client"]).limit(10000),
    db.from("workout_checkins").select("client_id, completed_at").in("client_id", ids).limit(10000),
    db.from("quest_claims").select("client_id, quest_id, period, xp, created_at").in("client_id", ids).limit(10000),
    db.from("fitness_tests").select("client_id, day, pushup, plank, reach, step").in("client_id", ids).limit(10000),
  ]);
  for (const v of visits.data ?? []) out.get(v.client_id as string)?.visits.push({ id: v.id as string, gymId: v.gym_id as string, at: v.at as string, day: v.day as string, method: v.method as "qr" | "gps", status: v.status as VisitStatus, distance: v.distance_m as number | null });
  for (const s of sessions.data ?? []) {
    const at = (s.checked_in_at as string | null) ?? (s.starts_at as string);
    out.get(s.client_id as string)?.sessions.push({ id: s.id as string, gymId: s.gym_id as string | null, day: bangkok(s.starts_at as string).date, at, status: s.status as SessionStatus } satisfies SessionFact);
  }
  for (const w of workouts.data ?? []) out.get(w.client_id as string)?.workoutDays.push(bangkok(w.completed_at as string).date);
  for (const c of claims.data ?? []) out.get(c.client_id as string)?.claims.push({ questId: c.quest_id as string, period: c.period as string, xp: c.xp as number, day: bangkok(c.created_at as string).date });
  for (const t of tests.data ?? []) out.get(t.client_id as string)?.tests!.push({ day: t.day as string, pushup: t.pushup as number | null, plank: t.plank as number | null, reach: t.reach == null ? null : Number(t.reach), step: t.step as number | null });
  return out;
}

/** quests (on ones only unless `all`), platform ones first */
export async function questList(o: { all?: boolean; gym?: string } = {}): Promise<Quest[]> {
  let q = createAdminClient().from("quests").select(QUEST_COLS).order("gym_id", { ascending: true, nullsFirst: true }).order("created_at");
  if (!o.all) q = q.eq("active", true);
  if (o.gym) q = q.eq("gym_id", o.gym);
  const { data } = await q;
  return (data ?? []) as Quest[];
}

/** gyms with a pin (for location check-in) and which of them are partners */
export async function checkinGyms(): Promise<CheckinGym[]> {
  const { data } = await createAdminClient().from("gyms").select("id, name, area, lat, lng, partner").eq("status", "active").not("lat", "is", null).order("name");
  return (data ?? []) as CheckinGym[];
}
export async function gymNames(): Promise<Map<string, string>> {
  const { data } = await createAdminClient().from("gyms").select("id, name");
  return new Map((data ?? []).map((g) => [g.id as string, g.name as string]));
}

/** buddies: both added each other; `waiting` = I added them, `incoming` = they added me */
export async function friendsOf(clientId: string) {
  const db = createAdminClient();
  const { data } = await db.from("quest_friends").select("client_id, friend_id").or(`client_id.eq.${clientId},friend_id.eq.${clientId}`).limit(200);
  const out = new Set((data ?? []).filter((r) => r.client_id === clientId).map((r) => r.friend_id as string));
  const inc = new Set((data ?? []).filter((r) => r.friend_id === clientId).map((r) => r.client_id as string));
  const ids = [...new Set([...out, ...inc])];
  const { data: ps } = ids.length ? await db.from("quest_players").select("client_id, nickname, playing").in("client_id", ids) : { data: [] };
  const nick = new Map((ps ?? []).map((p) => [p.client_id as string, p]));
  const row = (id: string) => ({ id, nickname: (nick.get(id)?.nickname as string | undefined) ?? "ผู้เล่น", playing: !!nick.get(id)?.playing });
  return {
    mutual: ids.filter((id) => out.has(id) && inc.has(id)).map(row),
    waiting: [...out].filter((id) => !inc.has(id)).map(row),
    incoming: [...inc].filter((id) => !out.has(id)).map(row),
  };
}

/** players on the monthly board (opted in, playing) */
export async function boardPlayers() {
  const { data } = await createAdminClient().from("quest_players").select("client_id, nickname").eq("playing", true).eq("board", true).limit(500);
  return (data ?? []).map((p) => ({ clientId: p.client_id as string, nickname: p.nickname as string }));
}

/** a gym's board for its page: earlier days only, counts + opted-in nicknames */
export async function gymBoardFor(gymId: string, today = todayISO()) {
  const db = createAdminClient();
  const from = `${today.slice(0, 7)}-01` < bangkok(Date.now() - 8 * 86_400_000).date ? `${today.slice(0, 7)}-01` : bangkok(Date.now() - 8 * 86_400_000).date;
  const [{ data: visits }, { data: sessions }, { data: players }] = await Promise.all([
    db.from("gym_visits").select("client_id, day").eq("gym_id", gymId).in("status", ["ok", "pending"]).gte("day", from).lt("day", today).limit(5000),
    db.from("onsite_sessions").select("client_id, starts_at").eq("gym_id", gymId).eq("status", "done").gte("starts_at", `${from}T00:00:00+07:00`).limit(5000),
    db.from("quest_players").select("client_id, nickname, board, playing"),
  ]);
  const on = new Set((players ?? []).filter((p) => p.playing).map((p) => p.client_id as string));
  const nick = new Map((players ?? []).filter((p) => p.playing && p.board).map((p) => [p.client_id as string, p.nickname as string]));
  const all = [
    ...(visits ?? []).map((v) => ({ clientId: v.client_id as string, day: v.day as string })),
    ...(sessions ?? []).map((s) => ({ clientId: s.client_id as string, day: bangkok(s.starts_at as string).date })),
  ].filter((v) => on.has(v.clientId));
  return gymBoard(all, nick, today);
}

/** rewards a gym has to hand over, and how many it handed over this month */
export async function gymRewards(gymId: string) {
  const db = createAdminClient();
  const month = `${todayISO().slice(0, 7)}-01`;
  const [{ count: ready }, { count: used }, { data: recent }] = await Promise.all([
    db.from("quest_claims").select("id", { count: "exact", head: true }).eq("reward_gym_id", gymId).eq("reward_status", "ready").gte("reward_expires", todayISO()),
    db.from("quest_claims").select("id", { count: "exact", head: true }).eq("reward_gym_id", gymId).eq("reward_status", "used").gte("used_at", `${month}T00:00:00+07:00`),
    db.from("quest_claims").select("id, reward_label, used_at, client:profiles!quest_claims_client_id_fkey(full_name)").eq("reward_gym_id", gymId).eq("reward_status", "used").order("used_at", { ascending: false }).limit(10),
  ]);
  return { ready: ready ?? 0, used: used ?? 0, recent: (recent ?? []).map((r) => ({ id: r.id as string, label: r.reward_label as string, at: r.used_at as string, name: shortName(one(r.client as unknown as { full_name: string } | null)?.full_name) })) };
}
