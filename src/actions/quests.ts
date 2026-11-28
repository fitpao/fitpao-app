"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomInt } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { safePath } from "@/lib/safe-path";
import { addDays } from "@/lib/dates";
import { bangkok } from "@/lib/onsite";
import { readCheckinToken, verifyCheckinToken } from "@/lib/checkin-token";
import {
  checkNickname, cleanFriendCode, countedVisits, gpsCheck, MAX_FRIENDS, newFriendCode, newRewardCode, periodOf, questProgress, REWARD_DAYS, travelFlag,
  visitStatus, visitXp, XP, type Quest,
} from "@/lib/quests";
import { checkinGyms, friendsOf, loadFacts, questPlayer } from "@/lib/quest-data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Q = "/client/quests";
function back(path: string, message: string, isError = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
async function questsOn(path = Q) {
  if (!(await getSwitches()).quests) back("/client", "ภารกิจยังไม่เปิดให้บริการ", true);
  return path;
}

// ================================================================ joining and settings
/** quests are opt-in: a nickname for boards, a friend code; nothing about the client is shown anywhere until then */
export async function startQuests(formData: FormData) {
  const me = await requireRole("client");
  await questsOn();
  const after = safePath(str(formData, "back"), `${Q}/in`) ?? Q;
  const nickname = str(formData, "nickname").replace(/\s+/g, " ");
  const bad = checkNickname(nickname);
  if (bad) back(Q, bad, true);
  const db = createAdminClient();
  const p = await questPlayer(me.id);
  if (p) {
    await db.from("quest_players").update({ playing: true, nickname, updated_at: new Date().toISOString() }).eq("client_id", me.id);
  } else {
    for (let i = 0; i < 5; i++) {
      const { error } = await db.from("quest_players").insert({ client_id: me.id, nickname, friend_code: newFriendCode(randomInt) });
      if (!error) break;
      if (!/friend_code/.test(error.message) || i === 4) back(Q, "เริ่มภารกิจไม่สำเร็จ ลองอีกครั้ง", true);
    }
  }
  revalidatePath("/client", "layout");
  if (after !== Q) redirect(after);
  back(Q, "เปิดภารกิจแล้ว เช็คอินยิมแรกได้เลย");
}

export async function saveQuestSettings(formData: FormData) {
  const me = await requireRole("client");
  await questsOn();
  const here = `${Q}?tab=settings`;
  const nickname = str(formData, "nickname").replace(/\s+/g, " ");
  const bad = checkNickname(nickname);
  if (bad) back(here, bad, true);
  const { data } = await createAdminClient().from("quest_players").update({ nickname, board: formData.get("board") === "on", updated_at: new Date().toISOString() }).eq("client_id", me.id).select("client_id");
  if (!data?.length) back(Q, "ยังไม่ได้เปิดภารกิจ", true);
  revalidatePath(Q);
  back(here, "บันทึกแล้ว");
}

/** switch quests off: hidden from boards and buddies; check-ins, XP and rewards stay for when they come back */
export async function stopQuests() {
  const me = await requireRole("client");
  await createAdminClient().from("quest_players").update({ playing: false, board: false, updated_at: new Date().toISOString() }).eq("client_id", me.id);
  revalidatePath("/client", "layout");
  back(Q, "ปิดภารกิจแล้ว ประวัติและรางวัลยังเก็บไว้ เปิดใหม่เมื่อไรก็ได้");
}

export async function addFriend(formData: FormData) {
  const me = await requireRole("client");
  await questsOn();
  const here = `${Q}?tab=settings`;
  const code = cleanFriendCode(str(formData, "code"));
  if (!code) back(here, "รหัสเพื่อนมี 6 ตัว", true);
  const db = createAdminClient();
  const [mine, { data: them }] = await Promise.all([questPlayer(me.id), db.from("quest_players").select("client_id, playing").eq("friend_code", code).maybeSingle()]);
  if (!mine?.playing) back(Q, "เปิดภารกิจก่อน", true);
  if (!them || !them.playing) back(here, "ไม่พบรหัสเพื่อนนี้", true);
  if (them.client_id === me.id) back(here, "นี่คือรหัสของคุณเอง", true);
  const f = await friendsOf(me.id);
  if (f.mutual.length + f.waiting.length >= MAX_FRIENDS) back(here, `เพิ่มเพื่อนได้สูงสุด ${MAX_FRIENDS} คน`, true);
  await db.from("quest_friends").upsert({ client_id: me.id, friend_id: them.client_id }, { onConflict: "client_id,friend_id", ignoreDuplicates: true });
  revalidatePath(Q);
  back(here, f.incoming.some((x) => x.id === them.client_id) ? "เป็นคู่หูกันแล้ว" : "เพิ่มแล้ว รอเพื่อนเพิ่มรหัสคุณกลับ");
}
export async function removeFriend(formData: FormData) {
  const me = await requireRole("client");
  const id = str(formData, "friend_id");
  if (!UUID.test(id)) back(`${Q}?tab=settings`, "ไม่พบเพื่อน", true);
  await createAdminClient().from("quest_friends").delete().or(`and(client_id.eq.${me.id},friend_id.eq.${id}),and(client_id.eq.${id},friend_id.eq.${me.id})`);
  revalidatePath(Q);
  back(`${Q}?tab=settings`, "เอาออกแล้ว");
}

// ================================================================ checking in
export type CheckinState = { ok: boolean; title: string; detail?: string; at: number } | null;

/** the one place a check-in is written: once per gym per day, impossible travel held for the admin */
async function recordVisit(clientId: string, gym: { id: string; name: string; lat: number | null; lng: number | null }, method: "qr" | "gps", distance: number | null): Promise<CheckinState> {
  const at = Date.now();
  const p = await questPlayer(clientId);
  if (!p?.playing) return { ok: false, title: "ยังไม่ได้เปิดภารกิจ", detail: "เปิดภารกิจที่หน้า “ภารกิจ” ก่อน", at };
  const db = createAdminClient();
  const today = bangkok(at).date;
  const [{ data: last }, { count: workouts }, { count: sessions }] = await Promise.all([
    db.from("gym_visits").select("gym_id, at, gym:gyms(name, lat, lng)").eq("client_id", clientId).neq("status", "void").order("at", { ascending: false }).limit(1).maybeSingle(),
    db.from("workout_checkins").select("workout_id", { count: "exact", head: true }).eq("client_id", clientId).gte("completed_at", `${today}T00:00:00+07:00`),
    db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("status", "done").gte("starts_at", `${today}T00:00:00+07:00`).lt("starts_at", `${addDays(today, 1)}T00:00:00+07:00`),
  ]);
  let flag: string | null = null;
  const lg = last ? ((Array.isArray(last.gym) ? last.gym[0] : last.gym) as { name: string; lat: number | null; lng: number | null } | null) : null;
  if (last && last.gym_id !== gym.id && lg?.lat != null && lg.lng != null && gym.lat != null && gym.lng != null) {
    flag = travelFlag({ gym: { name: lg.name, lat: lg.lat, lng: lg.lng }, at: Date.parse(last.at as string) }, { gym: { name: gym.name, lat: gym.lat, lng: gym.lng }, at });
  }
  const status = visitStatus({ method, flag, trainedToday: (workouts ?? 0) + (sessions ?? 0) > 0 });
  const facts = (await loadFacts([clientId])).get(clientId)!;
  const firstAtGym = !countedVisits(facts).some((v) => v.gymId === gym.id);
  const { error } = await db.from("gym_visits").insert({ client_id: clientId, gym_id: gym.id, at: new Date(at).toISOString(), day: today, method, status, distance_m: distance, flag });
  if (error) return /duplicate|unique/i.test(error.message) ? { ok: false, title: "วันนี้เช็คอินที่นี่แล้ว", detail: "นับแต้มวันละครั้งต่อยิม พรุ่งนี้มาใหม่ได้", at } : { ok: false, title: "เช็คอินไม่สำเร็จ", detail: "ลองอีกครั้ง", at };
  revalidatePath(Q);
  const xp = visitXp({ method }, firstAtGym);
  if (status === "flagged") return { ok: true, title: "เช็คอินแล้ว รอทีมงานตรวจ", detail: "ระบบพักเช็คอินที่ห่างจากเช็คอินก่อนหน้าเร็วผิดปกติ ทีมงานจะดูและนับให้ถ้าถูกต้อง", at };
  if (status === "pending") return { ok: true, title: `เช็คอิน${gym.name}แล้ว`, detail: `บันทึกการฝึกวันนี้ (หรือเทรนกับเทรนเนอร์) แล้วจะได้ +${xp} XP${firstAtGym ? " รวมโบนัสยิมใหม่" : ""}`, at };
  return { ok: true, title: `เช็คอิน${gym.name}แล้ว +${xp} XP`, detail: firstAtGym ? `ยิมใหม่! รวมโบนัส ${method === "gps" ? XP.newGymGps : XP.newGym} XP` : "นับแต้มวันละครั้งต่อยิม", at };
}

/** the phone's position, sent only when the client presses check in, compared with the gym's pin, then dropped */
export async function gpsCheckin(_: CheckinState, formData: FormData): Promise<CheckinState> {
  const me = await requireRole("client");
  const at = Date.now();
  if (!(await getSwitches()).quests) return { ok: false, title: "ภารกิจยังไม่เปิดให้บริการ", at };
  const gymId = str(formData, "gym_id");
  const pos = { lat: Number(str(formData, "lat")), lng: Number(str(formData, "lng")), accuracy: Number(str(formData, "accuracy")) };
  if (!UUID.test(gymId) || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng) || Math.abs(pos.lat) > 90 || Math.abs(pos.lng) > 180) return { ok: false, title: "ไม่พบตำแหน่ง", detail: "อนุญาตให้ใช้ตำแหน่งแล้วลองอีกครั้ง", at };
  const gym = (await checkinGyms()).find((g) => g.id === gymId);
  if (!gym) return { ok: false, title: "ไม่พบยิมนี้", at };
  const c = gpsCheck(pos, gym);
  if (!c.ok) return { ok: false, title: "ยังเช็คอินไม่ได้", detail: c.error, at };
  return recordVisit(me.id, gym, "gps", c.distance);
}

/** the counter's QR, opened on the client's phone and confirmed */
export async function qrCheckin(formData: FormData) {
  const me = await requireRole("client");
  await questsOn();
  const t = readCheckinToken(str(formData, "token"));
  if (!t) back(Q, "QR ไม่ถูกต้อง", true);
  const { data: gym } = await createAdminClient().from("gyms").select("id, name, lat, lng, status, checkin_secret").eq("id", t.gymId).maybeSingle();
  if (!gym || gym.status !== "active") back(Q, "ไม่พบยิมนี้", true);
  const v = verifyCheckinToken(t, gym.checkin_secret as string);
  if (v !== "ok") back(Q, v === "expired" ? "QR หมดอายุแล้ว สแกนจอที่เคาน์เตอร์อีกครั้ง (QR เปลี่ยนทุกนาที)" : "QR ไม่ถูกต้อง", true);
  const r = await recordVisit(me.id, gym as { id: string; name: string; lat: number | null; lng: number | null }, "qr", null);
  back(Q, `${r!.title}${r!.detail ? ` · ${r!.detail}` : ""}`, !r!.ok);
}

// ================================================================ finishing a quest
export async function claimQuest(formData: FormData) {
  const me = await requireRole("client");
  await questsOn();
  const id = str(formData, "quest_id");
  if (!UUID.test(id)) back(Q, "ไม่พบภารกิจ", true);
  const db = createAdminClient();
  const [player, { data: quest }, { data: partners }] = await Promise.all([
    questPlayer(me.id),
    db.from("quests").select("id, code, kind, title, description, metric, target, period, xp, gym_id, reward_kind, reward_label, active, partner_id, reward_voucher_id").eq("id", id).maybeSingle(),
    db.from("gyms").select("id").eq("partner", true).eq("status", "active"),
  ]);
  if (!player?.playing) back(Q, "เปิดภารกิจก่อน", true);
  const q = quest as Quest | null;
  if (!q?.active) back(Q, "ภารกิจนี้ปิดแล้ว", true);
  if (q.kind === "sponsor" && !(await getSwitches()).ads) back(Q, "ภารกิจนี้ปิดแล้ว", true);
  const today = bangkok(Date.now()).date;
  const buddies = q.metric === "buddy" ? (await friendsOf(me.id)).mutual.filter((f) => f.playing).map((f) => f.id) : [];
  const facts = await loadFacts([me.id, ...buddies]);
  const p = questProgress(facts.get(me.id)!, q, { today, partnerGyms: (partners ?? []).map((g) => g.id as string), buddies: buddies.map((b) => facts.get(b)!) });
  if (p.claimed) back(Q, "รับรางวัลภารกิจนี้ไปแล้ว", true);
  if (!p.done) back(Q, `ยังไม่ครบ (${p.value}/${p.target})`, true);
  const reward = q.reward_kind && q.gym_id ? { reward_kind: q.reward_kind, reward_label: q.reward_label, reward_gym_id: q.gym_id, reward_status: "ready", reward_expires: addDays(today, REWARD_DAYS) } : {};
  for (let i = 0; i < 5; i++) {
    const { error } = await db.from("quest_claims").insert({ client_id: me.id, quest_id: q.id, period: periodOf(q.period, today), xp: q.xp, ...reward, ...(q.reward_kind ? { reward_code: newRewardCode(randomInt) } : {}) });
    if (!error) break;
    if (/quest_claims_client_id_quest_id_period_key|duplicate key value violates unique constraint "quest_claims_client/.test(error.message)) back(Q, "รับรางวัลภารกิจนี้ไปแล้ว", true);
    if (!/reward_code/.test(error.message) || i === 4) back(Q, "รับรางวัลไม่สำเร็จ ลองอีกครั้ง", true);
  }
  // a sponsor's code as the reward: collected for the client (if codes are left), shown in ดีลพิเศษ → โค้ดของฉัน
  let code = "";
  if (q.reward_voucher_id) {
    const { data: vc, error: ve } = await db.rpc("claim_voucher", { p_voucher: q.reward_voucher_id, p_client: me.id, p_source: "quest" });
    if (!ve && vc) {
      await db.from("quest_claims").update({ voucher_claim_id: vc as string }).eq("client_id", me.id).eq("quest_id", q.id).eq("period", periodOf(q.period, today));
      code = " · ได้โค้ดจากสปอนเซอร์ ดูที่ ดีลพิเศษ → โค้ดของฉัน";
    } else code = " · โค้ดจากสปอนเซอร์หมดแล้ว";
  }
  revalidatePath(Q);
  back(q.reward_kind ? `${Q}?tab=rewards` : Q, q.reward_kind ? `ภารกิจสำเร็จ +${q.xp} XP · ${q.reward_label} แสดงรหัสที่เคาน์เตอร์ได้เลย` : `ภารกิจสำเร็จ +${q.xp} XP${code}`);
}
