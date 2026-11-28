"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { audit, done, requireAdmin } from "@/lib/admin";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { getPricing } from "@/lib/pricing-data";
import { cancelOutcome, CANCEL_FREE_H, packLabel, refundAmount, USES_SESSION } from "@/lib/onsite";
import { notify } from "@/lib/notify-onsite";
import {
  EXTEND_REASONS, extendAskError, extendedUntil, extendError, GRANT_MAX_DAYS, refundError, type ExtendAsk,
} from "@/lib/pack-requests";
import type { ActionResult } from "./workouts";

/**
 * คำร้องของลูกค้าเรื่องแพ็กเทรนที่ยิม (README 6.35): ขอขยายเวลา (ป่วย/บาดเจ็บ) และขอคืนเงินเพราะเปลี่ยนใจภายในวันที่แอดมินตั้ง.
 * Written with the server key after these checks (the table takes no writes from clients). The trainer is told the
 * outcome only: never the reason, the note or the doctor's note.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const C = "/client/onsite";
const BACK = "/admin/onsite";
const PACK_COLS = "id, client_id, trainer_id, kind, sessions, refunded_sessions, status, paid_at, expires_on, price_satang, venue_fee_satang, travel_fee_satang, client:profiles!session_packs_client_id_fkey(full_name), trainer:profiles!session_packs_trainer_id_fkey(full_name)";
type PackRow = {
  id: string; client_id: string; trainer_id: string; kind: string; sessions: number; refunded_sessions: number; status: string; paid_at: string | null; expires_on: string | null;
  price_satang: number; venue_fee_satang: number; travel_fee_satang: number | null; client: { full_name: string } | { full_name: string }[] | null; trainer: { full_name: string } | { full_name: string }[] | null;
};
const nameOf = (v: PackRow["client"]) => (Array.isArray(v) ? v[0] : v)?.full_name || "ลูกค้า";
type Db = ReturnType<typeof createAdminClient>;

async function loadPack(db: Db, id: string) {
  if (!UUID.test(id)) return null;
  const { data } = await db.from("session_packs").select(PACK_COLS).eq("id", id).maybeSingle();
  return (data as PackRow | null) ?? null;
}
/** every admin hears of a new request (in the app and by email, once per request) */
async function tellAdmins(db: Db, title: string, body: string, key: string) {
  const { data } = await db.from("profiles").select("id").eq("role", "admin").is("suspended_at", null).limit(20);
  notify(...((data ?? []) as { id: string }[]).map((a) => ({ userId: a.id, kind: "admin_pack_request", link: "/admin/onsite#requests", title, body, key: `${key}:${a.id}` })));
}
const files = (raw: FormDataEntryValue | null) => {
  try {
    const v = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(v) ? (v as { name?: unknown; path?: unknown }[]).map((f) => ({ name: String(f.name ?? "ไฟล์").slice(0, 120), path: String(f.path ?? "") })) : [];
  } catch {
    return [];
  }
};

/** ขอขยายเวลา: the client, on their own pack */
export async function requestPackExtension(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const me = await requireRole("client");
  const db = createAdminClient();
  const k = await loadPack(db, String(formData.get("pack_id") ?? ""));
  if (!k || k.client_id !== me.id) return { ok: false, error: "ไม่พบแพ็กนี้" };
  const { count: used } = await db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("pack_id", k.id).in("status", USES_SESSION);
  const bad = extendError(k, k.sessions - k.refunded_sessions - (used ?? 0), todayISO());
  if (bad) return { ok: false, error: bad };
  const ask: ExtendAsk = { reason: String(formData.get("reason") ?? ""), days: Number(formData.get("days")), note: String(formData.get("note") ?? "").trim(), files: files(formData.get("files")) };
  const err = extendAskError(ask, me.id);
  if (err) return { ok: false, error: err };
  const { data: row, error } = await db.from("pack_requests")
    .insert({ pack_id: k.id, client_id: me.id, kind: "extend", reason: ask.reason, days: ask.days, note: ask.note.slice(0, 500), files: ask.files })
    .select("id").single();
  if (error) return { ok: false, error: error.code === "23505" ? "มีคำร้องของแพ็กนี้รอแอดมินอยู่แล้ว" : "ส่งคำร้องไม่สำเร็จ ลองใหม่อีกครั้ง" };
  await tellAdmins(db, `${me.full_name || "ลูกค้า"} ขอขยายเวลาแพ็ก`, `${packLabel(k)} กับ ${nameOf(k.trainer)} · ขอ ${ask.days} วัน (${EXTEND_REASONS[ask.reason as keyof typeof EXTEND_REASONS]}) · ตรวจที่ เทรนเนอร์ที่ยิม`, `pack-req:${row.id}`);
  revalidatePath(C);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** เปลี่ยนใจ ขอคืนเงิน: within the admin's days after paying, nothing used; booked sessions are canceled now */
export async function requestPackRefund(formData: FormData) {
  const me = await requireRole("client");
  const db = createAdminClient();
  const k = await loadPack(db, String(formData.get("pack_id") ?? ""));
  if (!k || k.client_id !== me.id) done(C, "ไม่พบแพ็กนี้", true);
  const now = Date.now();
  const { data: rows } = await db.from("onsite_sessions").select("id, status, starts_at").eq("pack_id", k.id).in("status", USES_SESSION);
  const sessions = (rows ?? []) as { id: string; status: string; starts_at: string }[];
  // done, counted, or already started: the client has used the pack
  const taken = sessions.filter((s) => s.status !== "booked" || Date.parse(s.starts_at) <= now).length;
  const bad = refundError(k, taken, now, (await getPricing()).session.coolingOffDays);
  if (bad) done(C, bad, true);
  // a session booked too close to cancel for free stays booked: asking for a refund doesn't skip the late-cancel rule
  if (sessions.some((x) => x.status === "booked" && Date.parse(x.starts_at) > now && cancelOutcome("client", Date.parse(x.starts_at), now).late)) {
    done(C, `มีนัดที่จะถึงภายใน ${CANCEL_FREE_H} ชั่วโมง ซึ่งยกเลิกฟรีไม่ได้แล้ว จึงขอคืนเงินแบบเปลี่ยนใจตอนนี้ไม่ได้ ถ้ามีเหตุจำเป็นติดต่อแอดมิน`, true);
  }
  const { data: row, error } = await db.from("pack_requests").insert({ pack_id: k.id, client_id: me.id, kind: "refund", reason: "changed_mind" }).select("id").single();
  if (error) done(C, error.code === "23505" ? "มีคำร้องของแพ็กนี้รอแอดมินอยู่แล้ว ยกเลิกคำร้องเดิมก่อน" : "ส่งคำร้องไม่สำเร็จ ลองใหม่อีกครั้ง", true);
  const booked = sessions.filter((s) => s.status === "booked" && Date.parse(s.starts_at) > now).map((s) => s.id);
  if (booked.length) await db.from("onsite_sessions").update({ status: "canceled", canceled_by: me.id, canceled_at: new Date().toISOString() }).in("id", booked).eq("status", "booked");
  notify({ userId: k.trainer_id, kind: "pack_refund_asked", title: `${me.full_name || "ลูกค้า"} ขอยกเลิก${packLabel(k)}`, body: `ขอคืนเงินภายในวันที่กำหนด (ยังไม่ได้เทรน)${booked.length ? ` นัด ${booked.length} นัดถูกยกเลิกแล้ว` : ""} รอแอดมินคืนเงิน`, link: "/trainer/onsite", key: `pack-refund:${row.id}:t` });
  await tellAdmins(db, `${me.full_name || "ลูกค้า"} ขอคืนเงินแพ็ก (เปลี่ยนใจ)`, `${packLabel(k)} กับ ${nameOf(k.trainer)} · คืนในระบบชำระเงินแล้วบันทึกที่ เทรนเนอร์ที่ยิม`, `pack-req:${row.id}`);
  revalidatePath(C);
  revalidatePath("/trainer/onsite");
  revalidatePath("/admin", "layout");
  done(C, "ส่งคำขอคืนเงินแล้ว แอดมินคืนเงินเข้าช่องทางที่จ่ายภายใน 15 วัน");
}

/** the client takes back a request still waiting */
export async function withdrawPackRequest(formData: FormData) {
  const me = await requireRole("client");
  const id = String(formData.get("request_id") ?? "");
  if (UUID.test(id)) await createAdminClient().from("pack_requests").update({ status: "withdrawn", decided_at: new Date().toISOString() }).eq("id", id).eq("client_id", me.id).eq("status", "pending");
  revalidatePath(C);
  revalidatePath("/admin", "layout");
  done(C, "ยกเลิกคำร้องแล้ว");
}

/**
 * The admin decides. Extension: the days asked or fewer (up to GRANT_MAX_DAYS), the pack runs to the new date, both
 * sides are told. Refund: after refunding in the payment gateway (reference required), the pack's unused sessions are
 * refunded (the trainer's and the gym's parts go with them). Turned down: the reason goes to the client.
 */
export async function adminDecidePackRequest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("request_id") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);
  if (!UUID.test(id) || !["approve", "reject"].includes(outcome)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  const { data: r } = await db.from("pack_requests").select("id, pack_id, client_id, kind, reason, days, status").eq("id", id).maybeSingle();
  if (!r || r.status !== "pending") done(BACK, "รายการนี้ถูกจัดการไปแล้ว", true);
  const k = await loadPack(db, r.pack_id as string);
  if (!k) done(BACK, "ไม่พบแพ็ก", true);
  const now = new Date().toISOString();
  const who = nameOf(k.client);
  const decide = async (fields: Record<string, unknown>) => {
    const { data } = await db.from("pack_requests").update({ ...fields, decided_by: admin.id, decided_at: now }).eq("id", id).eq("status", "pending").select("id");
    if (!data?.length) done(BACK, "รายการนี้ถูกจัดการไปแล้ว", true);
  };

  if (outcome === "reject") {
    if (note.length < 5) done(BACK, "ใส่เหตุผลให้ลูกค้า (อย่างน้อย 5 ตัวอักษร)", true);
    await decide({ status: "rejected", decision_note: note });
    await audit(db, admin.id, r.kind === "extend" ? "pack_extend_rejected" : "pack_refund_rejected", "payment", k.id, { note });
    notify({ userId: k.client_id, kind: "pack_request_rejected", title: r.kind === "extend" ? "แอดมินยังไม่อนุมัติการขยายเวลา" : "แอดมินยังไม่อนุมัติการคืนเงิน", body: `เหตุผล: ${note}`, link: C, key: `pack-req:${id}:rejected` });
    revalidatePath("/admin", "layout");
    revalidatePath(C);
    done(BACK, "บันทึกแล้ว แจ้งลูกค้าแล้ว");
  }

  if (r.kind === "extend") {
    const days = Number(formData.get("days"));
    if (!Number.isInteger(days) || days < 1 || days > GRANT_MAX_DAYS) done(BACK, `ขยายได้ 1–${GRANT_MAX_DAYS} วัน`, true);
    const until = extendedUntil(k.expires_on, todayISO(), days);
    const { error } = await db.from("session_packs").update({ expires_on: until }).eq("id", k.id).eq("status", "paid");
    if (error) done(BACK, error.message, true);
    await decide({ status: "approved", granted_days: days, decision_note: note || null });
    await audit(db, admin.id, "pack_extend_approved", "payment", k.id, { asked: r.days, granted: days, from: k.expires_on, until });
    const end = formatThaiDate(until, "short");
    notify(
      { userId: k.client_id, kind: "pack_extended", title: `ขยายเวลาแพ็กแล้ว ใช้ได้ถึง ${end}`, body: `${packLabel(k)} กับ ${nameOf(k.trainer)} · อนุมัติ ${days} วัน`, link: C, key: `pack-req:${id}:c` },
      // the trainer hears the new end date only (no reason, no doctor's note)
      { userId: k.trainer_id, kind: "pack_extended", title: `แอดมินขยายเวลาแพ็กของ ${who}`, body: `${packLabel(k)} ใช้ได้ถึง ${end}`, link: "/trainer/onsite", key: `pack-req:${id}:t` },
    );
    revalidatePath("/admin", "layout");
    revalidatePath(C);
    revalidatePath("/trainer/onsite");
    done(BACK, `ขยายถึง ${end} แล้ว แจ้งลูกค้าและเทรนเนอร์แล้ว`);
  }

  // refund: everything not used goes back (nothing was used when it was asked; anything counted since stays)
  if (note.length < 3) done(BACK, "คืนเงินในระบบชำระเงินก่อน แล้วใส่เลขอ้างอิง", true);
  const { count: used } = await db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("pack_id", k.id).in("status", ["done", "late_cancel", "no_show_client"]);
  const n = k.sessions - k.refunded_sessions - (k.kind === "monthly" ? 0 : used ?? 0);
  if (n <= 0) done(BACK, "ไม่มีอะไรเหลือให้คืน", true);
  const { data: upd } = await db.from("session_packs").update({ refunded_sessions: k.refunded_sessions + n }).eq("id", k.id).eq("refunded_sessions", k.refunded_sessions).select("id");
  if (!upd?.length) done(BACK, "แพ็กนี้เพิ่งถูกแก้ ลองอีกครั้ง", true);
  await db.from("onsite_sessions").update({ status: "canceled", canceled_by: admin.id, canceled_at: now }).eq("pack_id", k.id).eq("status", "booked");
  let amount = refundAmount({ ...k, travel_fee_satang: k.travel_fee_satang ?? 0 }, n);
  // a monthly plan's gym membership (README 6.39): a change of mind in time takes it back too (the gym never had it)
  const { data: mem } = await db.from("session_packs").select("member_fee_satang, member_order_id").eq("id", k.id).maybeSingle();
  if (mem?.member_order_id && n === k.sessions) {
    const { data: back } = await db.from("gym_orders").update({ status: "refunded", refunded_at: now }).eq("id", mem.member_order_id).eq("status", "paid").select("id");
    if (back?.length) amount += Number(mem.member_fee_satang ?? 0);
  }
  await decide({ status: "approved", decision_note: note });
  await audit(db, admin.id, "onsite_refund", "payment", k.id, { sessions: n, amount_satang: amount, note, reason: "changed_mind" });
  notify(
    { userId: k.client_id, kind: "pack_refunded", title: "คืนเงินแพ็กแล้ว", body: `${packLabel(k)} · ${formatTHB(amount)} เข้าช่องทางที่จ่าย (บัตรเครดิตอาจใช้เวลาตามรอบบัตร)`, link: C, key: `pack-req:${id}:c` },
    { userId: k.trainer_id, kind: "pack_refunded", title: `คืนเงินแพ็กของ ${who} แล้ว`, body: `${packLabel(k)} ลูกค้าเปลี่ยนใจภายในวันที่กำหนด ยอดนี้ไม่เข้ากระเป๋ารายได้`, link: "/trainer/onsite", key: `pack-req:${id}:t` },
  );
  revalidatePath("/admin", "layout");
  revalidatePath(C);
  revalidatePath("/trainer/onsite");
  done(BACK, `บันทึกคืนเงิน ${formatTHB(amount)} แล้ว แจ้งลูกค้าและเทรนเนอร์แล้ว`);
}
