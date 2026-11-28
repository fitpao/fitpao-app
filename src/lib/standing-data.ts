import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bangkok, bookedDays, freeStarts, inHours, sessionsLeft, startsForPack, USES_SESSION } from "@/lib/onsite";
import { accessOn, busyStarts, trainerGymOrders, trainerSlots, trainerStaffGyms } from "@/lib/onsite-data";
import { planWeekly, pickText, type Pick } from "@/lib/standing";
import { notify, whenText } from "@/lib/notify-onsite";
import { todayISO } from "@/lib/dates";

/**
 * จองประจำทุกสัปดาห์ (README 6.45): book what a weekly rule can now. Every booking goes through book_session() in the
 * database (what's left, overlaps, the pack's end), after the same checks as a booking by hand: the trainer's hours
 * and the gym letting the trainer in.
 */
const WINDOW_DAYS = 14;
type Pack = { id: string; client_id: string; trainer_id: string; gym_id: string | null; kind: string; sessions: number; refunded_sessions: number; status: string; expires_on: string | null; gym: unknown };

export async function bookWeekly(packId: string, clientId: string, picks: Pick[], now = Date.now()) {
  const db = createAdminClient();
  const { data } = await db.from("session_packs").select("id, client_id, trainer_id, gym_id, kind, sessions, refunded_sessions, status, expires_on, gym:gyms(id, partner, trainer_policy, venue_fee_satang)").eq("id", packId).maybeSingle();
  const k = data as Pack | null;
  if (!k || k.client_id !== clientId) return { booked: [] as string[], ended: "ไม่พบแพ็ก" };
  const today = todayISO();
  if (k.status !== "paid" || (k.expires_on && k.expires_on < today)) return { booked: [], ended: "แพ็กหมดอายุหรือปิดแล้ว" };
  const [{ data: usedRows }, slots, busy, orders, staff] = await Promise.all([
    db.from("onsite_sessions").select("pack_id, starts_at, status").eq("pack_id", k.id).in("status", USES_SESSION),
    trainerSlots(k.trainer_id),
    busyStarts({ trainer: k.trainer_id, client: clientId }),
    trainerGymOrders(k.trainer_id),
    trainerStaffGyms(k.trainer_id),
  ]);
  const used = (usedRows ?? []) as { pack_id: string; starts_at: string; status: string }[];
  const left = sessionsLeft(k as never, used.length);
  if (left <= 0) return { booked: [], ended: k.kind === "monthly" ? "แพ็กนี้คืนเงินแล้ว" : "ใช้ครบทุกครั้งแล้ว" };
  const gym = (Array.isArray(k.gym) ? k.gym[0] : k.gym) as { id: string; partner: boolean; trainer_policy: "member" | "pass" | "closed"; venue_fee_satang: number } | null;
  const days = k.kind === "monthly" ? bookedDays(used) : null;
  const starts = startsForPack(k as never, freeStarts(slots, k.gym_id, busy, now, WINDOW_DAYS, now), used)
    .filter((t) => inHours(slots, k.gym_id, t) && !days?.has(bangkok(t).date) && (!gym || accessOn(gym, orders, bangkok(t).date, staff).ok));
  const plan = planWeekly(starts, picks, Number.isFinite(left) ? left : 99, k.kind === "monthly");
  const booked: string[] = [];
  for (const t of plan) {
    const { data: id, error } = await db.rpc("book_session", { p_pack: k.id, p_start: new Date(t).toISOString(), p_by: clientId });
    if (error) {
      if (/ใช้ครบ|หมดอายุ|คืนเงิน/.test(error.message)) break;
      continue; // taken meanwhile: skip that week
    }
    booked.push(new Date(t).toISOString());
    void id;
  }
  return { booked, ended: null as string | null };
}

/** the timed job: top up every running weekly rule; a pack used up or ended stops its rule */
export async function topUpWeekly(now = Date.now()) {
  const db = createAdminClient();
  const { data, error } = await db.from("standing_bookings").select("id, pack_id, client_id, picks").eq("active", true).limit(500);
  if (error) return { rules: 0, error: error.message };
  let booked = 0, ended = 0;
  for (const r of data ?? []) {
    const res = await bookWeekly(r.pack_id as string, r.client_id as string, r.picks as Pick[], now);
    if (res.ended && !/ใช้ครบ/.test(res.ended)) {
      await db.from("standing_bookings").update({ active: false, ended_at: new Date(now).toISOString(), ended_why: res.ended }).eq("id", r.id);
      ended++;
    }
    if (res.booked.length) {
      booked += res.booked.length;
      const { data: k } = await db.from("session_packs").select("trainer_id").eq("id", r.pack_id).maybeSingle();
      notify({ userId: r.client_id as string, kind: "booked", title: `จองประจำให้แล้ว ${res.booked.length} ครั้ง`, body: `${pickText(r.picks as Pick[])} · ครั้งแรก ${whenText(res.booked[0])}`, link: "/client/onsite", key: `weekly:${r.id}:${res.booked[0]}` });
      if (k) notify({ userId: k.trainer_id as string, kind: "booked", title: `ลูกค้าจองประจำ ${res.booked.length} ครั้ง`, body: `${pickText(r.picks as Pick[])} · ครั้งแรก ${whenText(res.booked[0])}`, link: "/trainer/onsite", key: `weekly-t:${r.id}:${res.booked[0]}` });
    }
  }
  return { rules: (data ?? []).length, booked, ended };
}
