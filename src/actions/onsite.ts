"use server";

import { revalidatePath } from "next/cache";
import { loadCoachPage } from "@/lib/coach-data";
import { redirect } from "next/navigation";
import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, requireRole } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { getSwitches } from "@/lib/switches";
import { getPricing } from "@/lib/pricing-data";
import { loadRank, RANKS } from "@/lib/rank";
import { mockAllowed } from "@/lib/payments";
import { applySessionPackEvent, startPackCheckout } from "@/lib/payments/onsite-packs";
import { newCode, cleanCode } from "@/lib/gym";
import {
  bangkok, bookedDays, bookingError, canCheckIn, canDispute, canReportAbsent, cancelOutcome, checkOwnPrice, checkSlots, CHECKIN_CODE_MIN, inHours, OFFER_DAYS, planFromValue, toMinute, USES_SESSION,
} from "@/lib/onsite";
import { checkOwnMonthly, mayOwnPrice, PLAN_TOO_BIG, planAllowed } from "@/lib/pricing";
import { accessOn, activeGyms, onsiteProfile, readiness, trainerGymOrders, trainerStaffGyms, trainerSlots } from "@/lib/onsite-data";
import { notify, sessionParties, whenText } from "@/lib/notify-onsite";
import { parsePicks, pickText } from "@/lib/standing";
import { parseLog } from "@/lib/session-log";
import { bookWeekly } from "@/lib/standing-data";
import { HEALTH_COLS, healthState, type HealthRow } from "@/lib/health-check";
import { isMapsLink, latLngFromText } from "@/lib/geo";
import { cleanPrep, PREP_BASE_MAX, PREP_EXTRA_MAX, prepFor, prepLines, toggleDone } from "@/lib/session-prep";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(path: string, message: string, isError = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const baht = (raw: FormDataEntryValue | null) => {
  const s = String(raw ?? "").replace(/,/g, "").trim();
  return s === "" ? null : Math.round(Number(s) * 100);
};
async function onsiteOn(path: string) {
  if (!(await getSwitches()).onsite) back(path, "เทรนเนอร์ที่ยิมยังไม่เปิดให้บริการ", true);
}
const T = "/trainer/onsite";
const C = "/client/onsite";

/**
 * The client or trainer of a session acting on it (cancel, no-show, dispute). These run with the server key, so the
 * account checks happen here: a suspended account (a banned trainer) can't report a client absent or cancel.
 */
async function sessionParty() {
  const me = await getCurrentProfile();
  if (!me || (me.role !== "client" && me.role !== "trainer")) redirect("/login");
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  return me as typeof me & { role: "client" | "trainer" };
}

// ================================================================ trainer: profile, price, gyms and hours
export async function saveOnsiteProfile(formData: FormData) {
  const me = await requireRole("trainer");
  const path = `${T}/setup`;
  // the words come from the coach page (โปรไฟล์ของฉัน): changed only with the admin's OK
  const page = await loadCoachPage(createAdminClient(), me.id);
  const headline = page?.headline ?? null;
  const about = page?.about ?? null;
  const specialties = page?.specialties ?? [];
  const rate = baht(formData.get("own_rate"));
  const trial = baht(formData.get("own_trial"));
  const db = createAdminClient();
  const [cfg, standing] = await Promise.all([getPricing(), loadRank(db, me.id, "onsite")]);
  const ranks = ["bronze", "silver", "gold", "platinum"];
  const mayOwn = cfg.session.ownFrom !== "none" && ranks.indexOf(standing.rank) >= ranks.indexOf(cfg.session.ownFrom);
  // the price is set at ปรับราคา (/trainer/prices); an older form that still sends it keeps working
  let own: { own_rate?: number | null; own_trial?: number | null } = {};
  if (formData.has("own_rate")) {
    own = { own_rate: null, own_trial: null };
    if (mayOwn && rate != null) {
      const bad = checkOwnPrice(cfg, rate, trial ?? 0);
      if (bad) back(path, bad, true);
      own = { own_rate: rate, own_trial: trial ?? 0 };
    }
  }
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, headline, about, specialties, listed: formData.get("listed") === "on", ...own });
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  back(path, "บันทึกแล้ว");
}

/**
 * ปรับราคา (/trainer/prices, README 6.32): trainers from the admin's `ownFrom` rank up set their own ที่ยิม price here
 * (within the admin's range, no approval); empty = back to the standard price. Others ask with proof (actions/coach.ts).
 */
export async function saveOwnPrice(formData: FormData) {
  const me = await requireRole("trainer");
  const path = "/trainer/prices";
  const rate = baht(formData.get("own_rate"));
  const trial = baht(formData.get("own_trial"));
  const db = createAdminClient();
  const [cfg, standing] = await Promise.all([getPricing(), loadRank(db, me.id, "onsite")]);
  if (!mayOwnPrice(cfg, standing.rank)) back(path, "ระดับของคุณยังตั้งราคาเองไม่ได้ ขอปรับราคาพร้อมหลักฐานให้แอดมินอนุมัติแทน", true);
  let own: { own_rate: number | null; own_trial: number | null } = { own_rate: null, own_trial: null };
  if (rate != null) {
    const bad = checkOwnPrice(cfg, rate, trial ?? 0);
    if (bad) back(path, bad, true);
    own = { own_rate: rate, own_trial: trial ?? 0 };
  }
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, ...own });
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  revalidatePath("/trainer/prices");
  back(path, rate != null ? "บันทึกราคาแล้ว ใช้กับแพ็กที่ขายหลังจากนี้" : "กลับไปใช้ราคากลางแล้ว");
}

/** ราคาเหมาเดือนของตัวเอง (ปรับราคา, README 6.34): trainers from the admin's `ownFrom` rank, within the admin's range; empty = the standard */
export async function saveOwnMonthly(formData: FormData) {
  const me = await requireRole("trainer");
  const path = "/trainer/prices";
  const perMonth = baht(formData.get("own_monthly"));
  const db = createAdminClient();
  const [cfg, standing] = await Promise.all([getPricing(), loadRank(db, me.id, "onsite")]);
  if (!mayOwnPrice(cfg, standing.rank)) back(path, "ระดับของคุณยังตั้งราคาเองไม่ได้ ขอปรับราคาพร้อมหลักฐานให้แอดมินอนุมัติแทน", true);
  if (perMonth != null) {
    const bad = checkOwnMonthly(cfg, perMonth);
    if (bad) back(path, bad, true);
  }
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, own_monthly: perMonth });
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  revalidatePath(path);
  back(path, perMonth != null ? "บันทึกราคาเหมาเดือนแล้ว ใช้กับแพ็กที่ขายหลังจากนี้" : "ราคาเหมาเดือนกลับไปใช้ราคากลางแล้ว");
}

/** ค่าเดินทางนอกสถานที่ (ปรับราคา): 0 up to the admin's cap per session, all the trainer's, no fee taken */
export async function saveTravelFee(formData: FormData) {
  const me = await requireRole("trainer");
  const path = "/trainer/prices";
  const fee = baht(formData.get("fee")) ?? 0;
  const { session } = await getPricing();
  if (!Number.isInteger(fee) || fee < 0 || fee > session.travelMax) back(path, `ค่าเดินทาง 0–${session.travelMax / 100} บาทต่อครั้ง`, true);
  const { error } = await createAdminClient().from("onsite_profiles").update({ mobile_fee_satang: fee }).eq("trainer_id", me.id);
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  revalidatePath("/trainer/prices");
  back(path, "บันทึกค่าเดินทางแล้ว ใช้กับการจองครั้งถัดไป");
}

/** set the weekly hours at one gym (adds the gym if new); hours can't clash with the trainer's other gyms */
export async function saveGymHours(formData: FormData) {
  const me = await requireRole("trainer");
  const path = `${T}/setup#gyms`;
  const raw = String(formData.get("gym_id") ?? "");
  // "mobile" = hours for training at clients' places (no gym)
  const gymId = raw === "mobile" ? null : raw;
  const gym = gymId ? (await activeGyms()).find((g) => g.id === gymId) : { name: "นอกยิม", partner: false, trainer_policy: "member" as const };
  if (!gym) back(`${T}/setup`, "เลือกยิมจากรายการ", true);
  if (gym.partner && gym.trainer_policy === "closed") back(`${T}/setup`, `${gym.name} ไม่รับเทรนเนอร์ข้างนอก`, true);
  const next: { dow: number; start_min: number; end_min: number }[] = [];
  for (let d = 1; d <= 7; d++) {
    if (formData.get(`on_${d}`) !== "on") continue;
    next.push({ dow: d, start_min: toMinute(String(formData.get(`start_${d}`) ?? "")), end_min: toMinute(String(formData.get(`end_${d}`) ?? "")) });
  }
  const others = (await trainerSlots(me.id)).filter((s) => s.gym_id !== gymId);
  const bad = checkSlots(next, others);
  if (bad) back(`${T}/setup`, bad, true);
  const db = createAdminClient();
  const del = db.from("trainer_slots").delete().eq("trainer_id", me.id);
  await (gymId ? del.eq("gym_id", gymId) : del.is("gym_id", null));
  const { error } = await db.from("trainer_slots").insert(next.map((s) => ({ ...s, trainer_id: me.id, gym_id: gymId })));
  if (error) back(`${T}/setup`, error.message, true);
  revalidatePath(T, "layout");
  back(path.replace("#gyms", ""), `บันทึกเวลาสอนที่ ${gym.name} แล้ว`);
}

/** stop teaching at a gym: only when no session there is still booked */
export async function removeGymHours(formData: FormData) {
  const me = await requireRole("trainer");
  const raw = String(formData.get("gym_id") ?? "");
  const gymId = raw === "mobile" ? null : raw;
  if (gymId && !UUID.test(gymId)) back(`${T}/setup`, "ไม่พบยิม", true);
  const db = createAdminClient();
  const q = db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("trainer_id", me.id).eq("status", "booked").gte("starts_at", new Date().toISOString());
  const { count } = await (gymId ? q.eq("gym_id", gymId) : q.is("gym_id", null));
  if (count) back(`${T}/setup`, `ยังมีนัดที่นี่อีก ${count} นัด ยกเลิกหรือเทรนให้ครบก่อน`, true);
  const del = db.from("trainer_slots").delete().eq("trainer_id", me.id);
  await (gymId ? del.eq("gym_id", gymId) : del.is("gym_id", null));
  revalidatePath(T, "layout");
  back(`${T}/setup`, "เอายิมออกแล้ว");
}

/** เทรนนอกยิม: base point (a Google Maps link or coordinates), radius and travel fee per session */
export async function saveMobileService(formData: FormData) {
  const me = await requireRole("trainer");
  const path = `${T}/setup`;
  const on = formData.get("mobile_on") === "on";
  const db = createAdminClient();
  if (!on) {
    await db.from("onsite_profiles").upsert({ trainer_id: me.id, mobile_on: false });
    revalidatePath(T, "layout");
    back(path, "ปิดรับเทรนนอกยิมแล้ว นัดที่มีอยู่ยังเหมือนเดิม");
  }
  const at = latLngFromText(String(formData.get("base") ?? ""));
  if (!at) back(path, "จุดตั้งต้น: วางพิกัดจาก Google Maps เช่น 13.7563, 100.5018 (กดค้างที่แผนที่แล้วคัดลอก)", true);
  const radius = Number(formData.get("radius"));
  if (!Number.isInteger(radius) || radius < 1 || radius > 30) back(path, "รัศมี 1–30 กม.", true);
  const fee = baht(formData.get("fee")) ?? 0;
  const { session } = await getPricing();
  if (!Number.isInteger(fee) || fee < 0 || fee > session.travelMax) back(path, `ค่าเดินทาง 0–${session.travelMax / 100} บาทต่อครั้ง`, true);
  const area = String(formData.get("area") ?? "").trim().slice(0, 120) || null;
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, mobile_on: true, mobile_lat: at.lat, mobile_lng: at.lng, mobile_radius_km: radius, mobile_fee_satang: fee, mobile_area: area });
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  back(path, "บันทึกการรับเทรนนอกยิมแล้ว ตั้งเวลา “นอกยิม” ด้านล่างด้วย");
}

/** the ID card and selfie were uploaded to kyc-docs/{me}/… from the browser; send them for the admin to check */
export async function submitIdCheck(formData: FormData) {
  const me = await requireRole("trainer");
  const path = `${T}/verify`;
  const name = String(formData.get("legal_name") ?? "").trim().replace(/\s+/g, " ");
  let files: string[] = [];
  try {
    files = JSON.parse(String(formData.get("files") ?? "[]"));
  } catch {
    files = [];
  }
  if (name.length < 2 || name.length > 120) back(path, "ใส่ชื่อ-นามสกุลตามบัตรประชาชน", true);
  if (!Array.isArray(files) || files.length < 2 || files.length > 4 || files.some((f) => typeof f !== "string" || !f.startsWith(`${me.id}/`) || f.includes(".."))) back(path, "แนบรูปบัตรประชาชนและรูปเซลฟี่คู่บัตรให้ครบ", true);
  const db = createAdminClient();
  const prev = await onsiteProfile(me.id);
  if (prev?.id_status === "verified") back(path, "ยืนยันตัวตนแล้ว", true);
  // older files of a rejected attempt go first
  const stale = (prev?.id_files ?? []).filter((f) => !files.includes(f));
  if (stale.length) await db.storage.from("kyc-docs").remove(stale);
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, id_status: "pending", id_legal_name: name, id_files: files, id_note: null });
  if (error) back(path, error.message, true);
  revalidatePath(T, "layout");
  back(path, "ส่งให้แอดมินตรวจแล้ว ปกติไม่เกิน 1 วันทำการ");
}

// ================================================================ trainer: selling
/** the monthly plan lengths on sale now (none when the admin turned monthly plans off) */
/** what is on sale now: the admin's pack sizes, and the monthly plan lengths (none when monthly plans are off) */
async function onSale() {
  const { session, monthly } = await getPricing();
  return { sizes: session.packs.map((p) => p.sessions), months: monthly.on ? monthly.plans.map((x) => x.months) : [] };
}
/** a plan as offer columns: months go in `sessions` for monthly plans */
const planRow = (p: NonNullable<ReturnType<typeof planFromValue>>) => (p.kind === "monthly" ? { kind: "monthly", sessions: p.months } : { kind: "pack", sessions: p.sessions });

export async function createOffer(formData: FormData) {
  const me = await requireRole("trainer");
  const path = `${T}/sell`;
  await onsiteOn(path);
  const [p, slots] = await Promise.all([onsiteProfile(me.id), trainerSlots(me.id)]);
  if (!readiness(p, slots).ready) back(path, "ยืนยันตัวตนและตั้งยิม/เวลาสอนให้ครบก่อน", true);
  const where = String(formData.get("gym_id") ?? "");
  const gymId = where === "mobile" ? null : where;
  if (!slots.some((s) => s.gym_id === gymId)) back(path, gymId ? "เลือกยิมที่คุณสอน" : "ตั้งเวลารับเทรนนอกยิมก่อน", true);
  if (!gymId && !p?.mobile_on) back(path, "เปิดรับเทรนนอกยิมก่อน (หน้า ยิม เวลา ราคา)", true);
  const sale = await onSale();
  const plan = planFromValue(formData.get("sessions"), sale.sizes, sale.months);
  if (!plan) back(path, "เลือกแพ็ก", true);
  if (plan.kind === "monthly" && !gymId) back(path, "แพ็กเหมาเดือนมีเฉพาะเทรนที่ยิม", true);
  const [cfg, standing] = await Promise.all([getPricing(), loadRank(createAdminClient(), me.id, "onsite")]);
  if (!planAllowed(cfg, standing.rank, plan)) back(path, `ระดับ ${RANKS[standing.rank].label} ยังขายแพ็กขนาดนี้ไม่ได้ (ขายได้ถึง ${cfg.session.maxPack[standing.rank]} ครั้ง / เหมา ${cfg.monthly.maxMonths[standing.rank]} เดือน)`, true);
  const clientId = String(formData.get("client_id") ?? "");
  if (clientId && !UUID.test(clientId)) back(path, "เลือกลูกค้าจากรายการ", true);
  const { data, error } = await createAdminClient()
    .from("session_offers")
    .insert({ trainer_id: me.id, gym_id: gymId, mode: gymId ? "gym" : "mobile", ...planRow(plan), client_id: clientId || null, note: String(formData.get("note") ?? "").trim().slice(0, 200) || null, expires_at: new Date(Date.now() + OFFER_DAYS * 86_400_000).toISOString() })
    .select("id")
    .single();
  if (error || !data) back(path, error?.message ?? "สร้างข้อเสนอไม่สำเร็จ", true);
  revalidatePath(path);
  redirect(`${path}?offer=${data.id}`);
}

export async function closeOffer(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("offer_id") ?? "");
  if (UUID.test(id)) await createAdminClient().from("session_offers").update({ closed_at: new Date().toISOString() }).eq("id", id).eq("trainer_id", me.id);
  revalidatePath(`${T}/sell`);
  back(`${T}/sell`, "ปิดลิงก์แล้ว");
}

// ================================================================ booking (both sides)
async function book(packId: string, start: number, actor: { id: string; role: "client" | "trainer" }, path: string, moveFrom?: { id: string; starts_at: string }) {
  await onsiteOn(path);
  if (!UUID.test(packId) || !Number.isFinite(start)) back(path, "เลือกเวลา", true);
  const db = createAdminClient();
  const { data: k } = await db.from("session_packs").select("id, client_id, trainer_id, gym_id, kind, sessions, refunded_sessions, status, expires_on, gym:gyms(id, partner, trainer_policy, venue_fee_satang, paused)").eq("id", packId).maybeSingle();
  if (!k || (actor.role === "client" ? k.client_id : k.trainer_id) !== actor.id) back(path, "ไม่พบแพ็กนี้", true);
  const [{ data: usedRows }, slots, orders, staff] = await Promise.all([
    db.from("onsite_sessions").select("id, starts_at, status").eq("pack_id", k.id).in("status", USES_SESSION),
    trainerSlots(k.trainer_id),
    trainerGymOrders(k.trainer_id),
    trainerStaffGyms(k.trainer_id),
  ]);
  // moving a session: its old time doesn't count (it is given back in the same step)
  const used = ((usedRows ?? []) as { id: string; starts_at: string; status: string }[]).filter((u) => u.id !== moveFrom?.id);
  const bad = bookingError(k, used.length, start, Date.now(), inHours(slots, k.gym_id, start), k.kind === "monthly" ? bookedDays(used) : undefined);
  if (bad) back(path, bad, true);
  const gym = (Array.isArray(k.gym) ? k.gym[0] : k.gym) as { id: string; partner: boolean; trainer_policy: "member" | "pass" | "closed"; venue_fee_satang: number; paused: boolean } | null;
  // a trainer without a card there can still be booked: the gym's day pass comes off their pay (book_session works it out)
  if (gym && !accessOn(gym, orders, bangkok(start).date, staff).ok) back(path, "ยิมนี้ไม่รับเทรนเนอร์ข้างนอกแล้ว เลือกยิมอื่นหรือทักเทรนเนอร์", true);
  const { data: sid, error } = moveFrom
    ? await db.rpc("move_session", { p_session: moveFrom.id, p_start: new Date(start).toISOString(), p_by: actor.id })
    : await db.rpc("book_session", { p_pack: k.id, p_start: new Date(start).toISOString(), p_by: actor.id });
  if (error) back(path, error.message, true);
  const s = await sessionParties(sid as string);
  if (s && moveFrom) {
    notify({ userId: s.trainer_id, kind: "booked", title: `${s.client} เลื่อนนัด`, body: `จาก ${whenText(moveFrom.starts_at)} เป็น ${whenText(s.starts_at)} ที่ ${s.place}`, link: T, key: `onsite-moved:${s.id}` });
  } else if (s) {
    const t = `${whenText(s.starts_at)} ที่ ${s.place}`;
    notify(actor.role === "trainer"
      ? { userId: s.client_id, kind: "booked", title: `${s.trainer} นัดเทรนให้คุณแล้ว`, body: t, link: C, key: `onsite-booked:${s.id}` }
      : { userId: s.trainer_id, kind: "booked", title: `${s.client} นัดเทรนแล้ว`, body: t, link: T, key: `onsite-booked:${s.id}` });
  }
  revalidatePath(T, "layout");
  revalidatePath(C);
  back(path, moveFrom ? `เลื่อนนัดแล้ว เป็น ${s ? whenText(s.starts_at) : "เวลาใหม่"}` : "นัดแล้ว");
}
export async function trainerBook(formData: FormData) {
  const me = await requireRole("trainer");
  await book(String(formData.get("pack_id") ?? ""), Number(formData.get("start")), { id: me.id, role: "trainer" }, T);
}
export async function clientBook(formData: FormData) {
  const me = await requireRole("client");
  await book(String(formData.get("pack_id") ?? ""), Number(formData.get("start")), { id: me.id, role: "client" }, C);
}

/** จองประจำทุกสัปดาห์ (README 6.45): pick days and a time once; the app books each week until the pack is used up */
export async function clientStartWeekly(formData: FormData) {
  const me = await requireRole("client");
  await onsiteOn(C);
  const packId = String(formData.get("pack_id") ?? "");
  const picks = parsePicks(formData.getAll("pick").map(String));
  if (!UUID.test(packId)) back(C, "ไม่พบแพ็กนี้", true);
  if (!picks) back(C, "เลือกวันและเวลาประจำ 1–4 วันต่อสัปดาห์", true);
  const db = createAdminClient();
  const { data: k } = await db.from("session_packs").select("id, client_id, status").eq("id", packId).maybeSingle();
  if (!k || k.client_id !== me.id || k.status !== "paid") back(C, "ไม่พบแพ็กนี้", true);
  await db.from("standing_bookings").update({ active: false, ended_at: new Date().toISOString(), ended_why: "ตั้งใหม่" }).eq("pack_id", packId).eq("active", true);
  const { data: rule, error } = await db.from("standing_bookings").insert({ pack_id: packId, client_id: me.id, picks }).select("id").single();
  if (error || !rule) back(C, "ตั้งจองประจำไม่สำเร็จ (รัน SQL 20261209010000_care_tools.sql แล้วหรือยัง)", true);
  const res = await bookWeekly(packId, me.id, picks!);
  if (res.booked.length) {
    const { data: t } = await db.from("session_packs").select("trainer_id").eq("id", packId).maybeSingle();
    if (t) notify({ userId: t.trainer_id as string, kind: "booked", title: `${me.full_name} จองประจำทุกสัปดาห์`, body: `${pickText(picks!)} · จองแล้ว ${res.booked.length} ครั้ง ครั้งแรก ${whenText(res.booked[0])}`, link: T, key: `weekly-start:${rule!.id}` });
  }
  revalidatePath(C);
  revalidatePath(T, "layout");
  back(C, res.booked.length ? `จองประจำ ${pickText(picks!)} แล้ว · จองให้ ${res.booked.length} ครั้ง ที่เหลือจองให้เองเมื่อถึงสัปดาห์นั้น` : `ตั้งจองประจำ ${pickText(picks!)} แล้ว · ช่วงนี้ยังไม่มีเวลาว่างตรงกัน ระบบจะจองให้เมื่อมี`);
}

export async function clientStopWeekly(formData: FormData) {
  const me = await requireRole("client");
  const id = String(formData.get("rule_id") ?? "");
  if (UUID.test(id)) await createAdminClient().from("standing_bookings").update({ active: false, ended_at: new Date().toISOString(), ended_why: "ลูกค้าหยุดเอง" }).eq("id", id).eq("client_id", me.id).eq("active", true);
  revalidatePath(C);
  back(C, "หยุดจองประจำแล้ว นัดที่จองไว้ยังอยู่");
}

/** the client moves a session to another of the trainer's open times: free 12 h or more ahead, in one step (README 6.44) */
export async function clientMoveSession(formData: FormData) {
  const me = await requireRole("client");
  const id = String(formData.get("session_id") ?? "");
  const { data: s } = await createAdminClient().from("onsite_sessions").select("id, client_id, pack_id, starts_at, status, checked_in_at").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!s || s.client_id !== me.id || s.status !== "booked" || s.checked_in_at) back(C, "เลื่อนนัดนี้ไม่ได้", true);
  if (cancelOutcome("client", Date.parse(s.starts_at), Date.now()).late) back(C, "เลื่อนฟรีได้ก่อนนัด 12 ชั่วโมงเท่านั้น ถ้ามีเหตุจำเป็นทักเทรนเนอร์", true);
  await book(s.pack_id, Number(formData.get("start")), { id: me.id, role: "client" }, C, { id: s.id, starts_at: s.starts_at });
}

/** cancel a booked session: the trainer always gives it back; the client does only 12 h ahead */
export async function cancelSession(formData: FormData) {
  const me = await sessionParty();
  const path = me.role === "trainer" ? T : C;
  const id = String(formData.get("session_id") ?? "");
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, client_id, trainer_id, starts_at, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!s || (me.role === "trainer" ? s.trainer_id : s.client_id) !== me.id || s.status !== "booked") back(path, "ยกเลิกนัดนี้ไม่ได้", true);
  const start = Date.parse(s.starts_at);
  if (start < Date.now()) back(path, "นัดนี้เริ่มไปแล้ว ใช้ปุ่ม ไม่มา แทน", true);
  const out = cancelOutcome(me.role, start, Date.now());
  await db.from("onsite_sessions").update({ status: out.status, canceled_by: me.id, canceled_at: new Date().toISOString(), trainer_late: me.role === "trainer" && out.late }).eq("id", s.id).eq("status", "booked");
  const ps = await sessionParties(s.id);
  if (ps) notify(me.role === "trainer"
    ? { userId: ps.client_id, kind: "canceled", title: `${ps.trainer} ยกเลิกนัด`, body: `${whenText(ps.starts_at)} · ครั้งนี้คืนเข้าแพ็กแล้ว นัดเวลาใหม่ได้ในแอป`, link: C, key: `onsite-cancel:${ps.id}` }
    : { userId: ps.trainer_id, kind: "canceled", title: `${ps.client} ยกเลิกนัด`, body: `${whenText(ps.starts_at)}${out.status === "late_cancel" ? " · ยกเลิกไม่ถึง 12 ชั่วโมง นับเป็น 1 ครั้ง" : ""}`, link: T, key: `onsite-cancel:${ps.id}` });
  revalidatePath(T, "layout");
  revalidatePath(C);
  back(path, out.status === "late_cancel" ? "ยกเลิกแล้ว (ไม่ถึง 12 ชั่วโมงก่อนนัด นับเป็น 1 ครั้ง)" : "ยกเลิกแล้ว ครั้งนี้คืนเข้าแพ็ก");
}

// ================================================================ check-in (the trainer shows a QR, the client scans it)
export async function startCheckin(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("session_id") ?? "");
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, trainer_id, client_id, starts_at, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!s || s.trainer_id !== me.id || s.status !== "booked") back(T, "เช็คอินนัดนี้ไม่ได้", true);
  if (!canCheckIn(Date.parse(s.starts_at), Date.now())) back(T, "เช็คอินได้ตั้งแต่ 30 นาทีก่อนนัดถึง 1 ชั่วโมงหลังเวลานัด", true);
  // the client's health answers must be on file, current and not waiting on a doctor or an update (health-check.ts)
  const { data: health } = await db.from("client_intakes").select(HEALTH_COLS).eq("client_id", s.client_id).maybeSingle();
  const hs = healthState(health as unknown as HealthRow | null);
  if (!hs.canTrain) back(T, `ยังเริ่มไม่ได้: ${hs.blocker}`, true);
  for (let i = 0; i < 4; i++) {
    const { error } = await db.from("onsite_sessions").update({ checkin_code: newCode(randomInt), checkin_expires: new Date(Date.now() + CHECKIN_CODE_MIN * 60_000).toISOString() }).eq("id", s.id);
    if (!error) break;
  }
  redirect(`${T}/checkin/${s.id}`);
}

/** the client opened the trainer's QR link: this is the check-in (it uses one session of the pack) */
export async function confirmCheckin(formData: FormData) {
  const me = await requireRole("client");
  const code = cleanCode(String(formData.get("code") ?? ""));
  const db = createAdminClient();
  const { data: s } = code ? await db.from("onsite_sessions").select("id, client_id, starts_at, status, checkin_expires").eq("checkin_code", code).maybeSingle() : { data: null };
  if (!s || s.client_id !== me.id) back(C, "QR นี้ไม่ใช่นัดของคุณ ให้เทรนเนอร์เปิด QR ของนัดนี้", true);
  if (s.status !== "booked") back(C, "นัดนี้เช็คอินไปแล้วหรือปิดแล้ว", true);
  if (!s.checkin_expires || Date.parse(s.checkin_expires) < Date.now()) back(C, "QR หมดอายุแล้ว ให้เทรนเนอร์กดเปิด QR ใหม่", true);
  if (!canCheckIn(Date.parse(s.starts_at), Date.now())) back(C, "ยังไม่ถึงเวลาเช็คอินของนัดนี้", true);
  await db.from("onsite_sessions").update({ status: "done", checked_in_at: new Date().toISOString(), checkin_code: null, checkin_expires: null }).eq("id", s.id).eq("status", "booked");
  revalidatePath(C);
  revalidatePath(T, "layout");
  back(C, "เช็คอินแล้ว เทรนให้สนุก");
}

// ================================================================ absences and disputes
/** 20 minutes after the start: the trainer reports the client absent (counts) or the client the trainer (gives it back) */
export async function reportAbsent(formData: FormData) {
  const me = await sessionParty();
  const path = me.role === "trainer" ? T : C;
  const id = String(formData.get("session_id") ?? "");
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, client_id, trainer_id, starts_at, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!s || (me.role === "trainer" ? s.trainer_id : s.client_id) !== me.id || s.status !== "booked") back(path, "ทำรายการนี้ไม่ได้", true);
  if (!canReportAbsent(Date.parse(s.starts_at), Date.now())) back(path, "แจ้งได้หลังเวลานัด 20 นาที", true);
  await db.from("onsite_sessions").update({ status: me.role === "trainer" ? "no_show_client" : "no_show_trainer", reported_at: new Date().toISOString() }).eq("id", s.id).eq("status", "booked");
  const ps = await sessionParties(s.id);
  if (ps) notify(me.role === "trainer"
    ? { userId: ps.client_id, kind: "absent", title: "เทรนเนอร์แจ้งว่าคุณไม่มาตามนัด", body: `${whenText(ps.starts_at)} · นับเป็น 1 ครั้ง ถ้าไม่ถูกต้อง โต้แย้งในแอปได้ภายใน 24 ชั่วโมง`, link: C, key: `onsite-absent:${ps.id}` }
    : { userId: ps.trainer_id, kind: "absent", title: "ลูกค้าแจ้งว่าคุณไม่มาตามนัด", body: `${whenText(ps.starts_at)} กับ ${ps.client} · ครั้งนี้คืนให้ลูกค้า ถ้าไม่ถูกต้อง โต้แย้งในแอปได้ภายใน 24 ชั่วโมง`, link: T, key: `onsite-absent:${ps.id}` });
  revalidatePath(T, "layout");
  revalidatePath(C);
  back(path, me.role === "trainer" ? "บันทึกว่าลูกค้าไม่มาแล้ว (นับ 1 ครั้ง ลูกค้าโต้แย้งได้ใน 24 ชั่วโมง)" : "บันทึกว่าเทรนเนอร์ไม่มาแล้ว ครั้งนี้คืนเข้าแพ็ก (เทรนเนอร์โต้แย้งได้ใน 24 ชั่วโมง)");
}

/** the other side disagrees with an absence report: the admin decides (หลังบ้าน → เทรนเนอร์ที่ยิม) */
export async function disputeAbsence(formData: FormData) {
  const me = await sessionParty();
  const path = me.role === "trainer" ? T : C;
  const id = String(formData.get("session_id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (note.length < 5) back(path, "เล่าสั้น ๆ ว่าเกิดอะไรขึ้น", true);
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, client_id, trainer_id, status, reported_at, disputed_at").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  // the trainer disputes "trainer didn't come"; the client disputes "client didn't come"
  const mine = s && (me.role === "trainer" ? s.trainer_id === me.id && s.status === "no_show_trainer" : s.client_id === me.id && s.status === "no_show_client");
  if (!s || !mine || s.disputed_at) back(path, "โต้แย้งรายการนี้ไม่ได้", true);
  if (!canDispute(s.reported_at, Date.now())) back(path, "เลย 24 ชั่วโมงแล้ว ติดต่อผู้ดูแลฟิตเป้า", true);
  await db.from("onsite_sessions").update({ disputed_at: new Date().toISOString(), dispute_note: note }).eq("id", s.id);
  const ps = await sessionParties(s.id);
  if (ps) notify({ userId: me.role === "trainer" ? ps.client_id : ps.trainer_id, kind: "dispute", title: "มีข้อโต้แย้งเรื่องนัด", body: `${whenText(ps.starts_at)} · ผู้ดูแลฟิตเป้ากำลังตัดสิน ผลจะแจ้งในแอป`, link: me.role === "trainer" ? C : T, key: `onsite-dispute:${ps.id}` });
  revalidatePath(path);
  back(path, "ส่งให้แอดมินตัดสินแล้ว");
}

/** after a session: the trainer's note and what was done (one line per exercise); the client gets the recap (README 6.45) */
export async function saveTrainerNote(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("session_id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  const hasLog = formData.has("log");
  const parsed = parseLog(String(formData.get("log") ?? "").slice(0, 6000));
  if (hasLog && parsed.error) back(T, parsed.error, true);
  if (!UUID.test(id)) back(T, "ไม่พบนัดนี้", true);
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, client_id, status, logged_at").eq("id", id).eq("trainer_id", me.id).maybeSingle();
  if (!s) back(T, "ไม่พบนัดนี้", true);
  const patch: Record<string, unknown> = { trainer_note: note };
  if (hasLog) Object.assign(patch, { log: parsed.log.length ? parsed.log : null, logged_at: parsed.log.length ? new Date().toISOString() : null });
  const { error } = await db.from("onsite_sessions").update(patch).eq("id", id).eq("trainer_id", me.id);
  if (error) back(T, /log/.test(error.message) ? "บันทึกท่าไม่สำเร็จ (รัน SQL 20261209010000_care_tools.sql แล้วหรือยัง)" : "บันทึกไม่สำเร็จ", true);
  // the first time there is something to read: tell the client (once per session)
  if (s!.status === "done" && !s!.logged_at && (parsed.log.length || note)) {
    notify({ userId: s!.client_id as string, kind: "recap", title: "สรุปหลังเทรนพร้อมแล้ว", body: `${me.full_name} บันทึก${parsed.log.length ? `ท่าที่ทำ ${parsed.log.length} ท่า` : "โน้ต"}ให้แล้ว ดูแล้วให้คะแนนได้ในหน้าเดียว`, link: `/client/onsite/session/${id}`, key: `recap:${id}` });
  }
  revalidatePath(T, "layout");
  revalidatePath(C, "layout");
  back(T, "บันทึกแล้ว ลูกค้าเห็นสรุปในแอป");
}

// ================================================================ getting ready (README 6.59)
const prepSqlMissing = (m: string) => /prep/.test(m) && /column|does not exist/.test(m);

/** the trainer's own list for every session (empty = back to the app's list) */
export async function savePrepDefaults(formData: FormData) {
  const me = await requireRole("trainer");
  const path = "/trainer/onsite/setup";
  const list = prepLines(String(formData.get("prep") ?? "").slice(0, 2000), PREP_BASE_MAX);
  const { error } = await createAdminClient().from("onsite_profiles").upsert({ trainer_id: me.id, prep: list.length ? list : null });
  if (error) back(path, prepSqlMissing(error.message) ? "บันทึกไม่สำเร็จ (รัน SQL 20261216000000_session_prep.sql แล้วหรือยัง)" : "บันทึกไม่สำเร็จ", true);
  revalidatePath(T, "layout");
  revalidatePath(C, "layout");
  back(path, list.length ? "บันทึกแล้ว ใช้กับทุกนัดของคุณ" : "กลับไปใช้รายการของแอปแล้ว");
}

/** what the trainer asks the client to bring or do for this one session; the client is told when something new is asked */
export async function setSessionPrep(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("session_id") ?? "");
  if (!UUID.test(id)) back(T, "ไม่พบนัดนี้", true);
  const picked = formData.getAll("preset").map(String);
  const own = prepLines(String(formData.get("own") ?? "").slice(0, 2000), PREP_EXTRA_MAX);
  const extra = cleanPrep([...picked, ...own], PREP_EXTRA_MAX);
  const db = createAdminClient();
  const { data: s, error: readErr } = await db.from("onsite_sessions").select("id, client_id, status, starts_at, prep_extra").eq("id", id).eq("trainer_id", me.id).maybeSingle();
  if (readErr && prepSqlMissing(readErr.message)) back(T, "ยังใช้ไม่ได้: รัน SQL 20261216000000_session_prep.sql ก่อน", true);
  if (!s) back(T, "ไม่พบนัดนี้", true);
  if (s!.status !== "booked" || Date.parse(s!.starts_at as string) <= Date.now()) back(T, "แก้ได้เฉพาะนัดที่ยังไม่ถึงเวลา", true);
  const { error } = await db.from("onsite_sessions").update({ prep_extra: extra }).eq("id", id).eq("trainer_id", me.id);
  if (error) back(T, "บันทึกไม่สำเร็จ", true);
  const before = new Set(((s!.prep_extra as string[] | null) ?? []).map((x) => x.toLowerCase()));
  const added = extra.filter((x) => !before.has(x.toLowerCase()));
  if (added.length) {
    notify({ userId: s!.client_id as string, kind: "reminder", title: `${me.full_name} ฝากเตรียมก่อนนัด`, body: `${whenText(s!.starts_at as string)} · ${added.join(", ")}`, link: C, key: `prep:${id}:${added.join("|").toLowerCase()}` });
  }
  revalidatePath(T, "layout");
  revalidatePath(C, "layout");
  back(T, extra.length ? "บันทึกแล้ว ลูกค้าเห็นในรายการเตรียมตัว" : "เอาของเฉพาะนัดนี้ออกแล้ว");
}

/** the client ticks (or unticks) one thing on the list; returns rather than redirects (called as the client taps) */
export async function tickPrep(sessionId: string, label: string, on: boolean): Promise<{ ok: boolean; error?: string }> {
  const me = await requireRole("client");
  if (!UUID.test(sessionId) || typeof label !== "string" || label.length > 80) return { ok: false, error: "ไม่พบรายการนี้" };
  const db = createAdminClient();
  const { data: s, error: readErr } = await db.from("onsite_sessions").select("id, trainer_id, status, prep_extra, prep_done").eq("id", sessionId).eq("client_id", me.id).maybeSingle();
  if (readErr) return { ok: false, error: prepSqlMissing(readErr.message) ? "ระบบยังไม่พร้อมบันทึก" : "บันทึกไม่สำเร็จ" };
  if (!s || s.status !== "booked") return { ok: false, error: "นัดนี้เปลี่ยนไปแล้ว" };
  const { data: prof } = await db.from("onsite_profiles").select("prep").eq("trainer_id", s.trainer_id).maybeSingle();
  const items = prepFor((prof?.prep as string[] | null) ?? null, (s.prep_extra as string[] | null) ?? []);
  const next = toggleDone(items, (s.prep_done as string[] | null) ?? [], label, !!on);
  if (!next) return { ok: false, error: "ไม่พบรายการนี้" };
  const { error } = await db.from("onsite_sessions").update({ prep_done: next }).eq("id", sessionId).eq("client_id", me.id);
  if (error) return { ok: false, error: "บันทึกไม่สำเร็จ" };
  revalidatePath(T, "layout");
  return { ok: true };
}

// ================================================================ buying
export async function buyOffer(formData: FormData) {
  const me = await getCurrentProfile();
  const offerId = String(formData.get("offer_id") ?? "");
  const path = `/onsite/o/${UUID.test(offerId) ? offerId : ""}`;
  if (!me) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  if (me.role !== "client") back(path, "ซื้อได้เฉพาะบัญชีลูกค้า", true);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  let url: string;
  try {
    url = await startPackCheckout({ clientId: me.id, email: claims?.claims?.email as string | undefined, offerId, place: placeFrom(formData) });
  } catch (e) {
    back(path, e instanceof Error ? e.message : "เริ่มชำระเงินไม่สำเร็จ", true);
  }
  redirect(url);
}

/** the client's place for a session outside a gym (label, address, map position from a Google Maps link) */
function placeFrom(f: FormData) {
  const label = String(f.get("place_label") ?? "").trim().replace(/\s+/g, " ");
  const address = String(f.get("place_address") ?? "").trim().replace(/\s+/g, " ");
  const map = String(f.get("place_map") ?? "").trim();
  if (!label && !address && !map) return null;
  if (map && /^https?:/i.test(map) && !isMapsLink(map)) return { label, address, map: "", at: null };
  return { label, address, map, at: map ? latLngFromText(map) : null };
}

export async function simulatePackPayment(formData: FormData) {
  if (!mockAllowed()) throw new Error("Mock payments are disabled");
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = String(formData.get("pack_id") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const { data: k } = await createAdminClient().from("session_packs").select("id, client_id, provider, provider_ref, total_satang").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!k || k.client_id !== me.id || k.provider !== "mock") redirect(C);
  await applySessionPackEvent({ provider: "mock", paymentId: k.id, providerRef: k.provider_ref ?? undefined, status: outcome === "success" ? "succeeded" : "failed", amountSatang: k.total_satang, currency: "THB", raw: { mock: true } });
  redirect(`${C}?status=${outcome === "success" ? "success" : "canceled"}`);
}

/** mark this account's notices read (the bell on เทรนที่ยิม) */
export async function markNoticesRead() {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", me.id).is("read_at", null);
  revalidatePath("/", "layout");
}

/** หาเทรนเนอร์: buy straight from a trainer's page (a one-hour offer for this client is made, then the usual checkout) */
export async function buyDirect(formData: FormData) {
  const me = await requireRole("client");
  const trainerId = String(formData.get("trainer_id") ?? "");
  const path = `/client/find/${UUID.test(trainerId) ? trainerId : ""}`;
  const sw = await getSwitches();
  if (!sw.onsite || !sw.find) back(path, "หาเทรนเนอร์ยังไม่เปิดให้บริการ", true);
  const where = String(formData.get("where") ?? "");
  const sale = await onSale();
  const plan = planFromValue(formData.get("sessions"), sale.sizes, sale.months);
  if (!plan) back(path, "เลือกแพ็ก", true);
  if (plan.kind === "monthly" && where === "mobile") back(path, "แพ็กเหมาเดือนมีเฉพาะเทรนที่ยิม เลือกยิมก่อน", true);
  const { findTrainers } = await import("@/lib/find-data");
  const [t] = await findTrainers({}, trainerId);
  if (!t) back(path, "ตอนนี้เทรนเนอร์คนนี้ไม่ได้รับลูกค้าใหม่", true);
  const gymId = where === "mobile" ? null : where;
  if (gymId ? !t.gyms.some((g) => g.id === gymId) : !t.mobile) back(path, "เลือกสถานที่เทรน", true);
  if (!planAllowed(await getPricing(), t.rank, plan)) back(path, PLAN_TOO_BIG, true);
  const db = createAdminClient();
  const { data: offer, error } = await db
    .from("session_offers")
    .insert({ trainer_id: t.id, gym_id: gymId, mode: gymId ? "gym" : "mobile", ...planRow(plan), client_id: me.id, note: "ซื้อจากหน้าหาเทรนเนอร์", expires_at: new Date(Date.now() + 3600_000).toISOString() })
    .select("id")
    .single();
  if (error || !offer) back(path, error?.message ?? "เริ่มชำระเงินไม่สำเร็จ", true);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  let url: string;
  try {
    url = await startPackCheckout({ clientId: me.id, email: claims?.claims?.email as string | undefined, offerId: offer.id, place: placeFrom(formData) });
  } catch (e) {
    await db.from("session_offers").update({ closed_at: new Date().toISOString() }).eq("id", offer.id);
    back(path, e instanceof Error ? e.message : "เริ่มชำระเงินไม่สำเร็จ", true);
  }
  redirect(url);
}
