"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayISO, addDays } from "@/lib/dates";
import { cleanStrokes } from "@/lib/signature";
import { seatError } from "@/lib/trainer-v2";
import { notify } from "@/lib/notify-onsite";

/**
 * สมาชิกของฉัน (README 6.71): the trainer's own packages, sold outside the app. Written with the server key after the
 * checks here; the database keeps the counts right (add_own_pack / use_own_pack lock the rows).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_READY = "ยังใช้ไม่ได้: แอดมินต้องรันไฟล์ SQL 20261222000000_own_members_launch.sql ก่อน";
const missing = (m?: string) => /does not exist|schema cache|could not find/i.test(m ?? "");
function back(path: string, msg: string, err = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${err ? "error" : "ok"}=${encodeURIComponent(msg)}`);
}
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

export async function addOwnPack(formData: FormData) {
  const me = await requireRole("trainer");
  const renewOf = String(formData.get("renewed_from") ?? "");
  const P = `/trainer/members/new${UUID.test(renewOf) ? `?renew=${renewOf}` : ""}`;
  const db = createAdminClient();
  let clientId = String(formData.get("client_id") ?? "");
  let name = text(formData.get("member_name"), 120);
  if (clientId) {
    if (!UUID.test(clientId)) back(P, "เลือกลูกค้าใหม่", true);
    const { data: ok } = await db.rpc("was_client_of", { p_trainer: me.id, p_client: clientId });
    if (!ok) back(P, "เลือกได้เฉพาะลูกค้าของคุณ หรือพิมพ์ชื่อสมาชิกเอง", true);
    if (!name) name = ((await db.from("profiles").select("full_name").eq("id", clientId).maybeSingle()).data?.full_name as string) ?? "";
  } else clientId = "";
  if (!name) back(P, "ใส่ชื่อสมาชิก", true);
  const phone = text(formData.get("member_phone"), 20);
  if (phone && !/^[0-9+ -]{6,20}$/.test(phone)) back(P, "เบอร์โทรไม่ถูกต้อง", true);
  const title = text(formData.get("title"), 120) || "แพ็กเทรนส่วนตัว";
  const kind = formData.get("kind") === "time" ? "time" : "sessions";
  const sessions = kind === "sessions" ? Number(formData.get("sessions")) : null;
  if (kind === "sessions" && (!Number.isInteger(sessions) || sessions! < 1 || sessions! > 500)) back(P, "จำนวนครั้ง 1–500", true);
  const priceRaw = String(formData.get("price") ?? "").replace(/,/g, "").trim();
  if (priceRaw && !/^\d+(\.\d{1,2})?$/.test(priceRaw)) back(P, "ราคาไม่ถูกต้อง", true);
  const today = todayISO();
  const starts = String(formData.get("starts_on") ?? today);
  const expires = String(formData.get("expires_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(starts) || starts < addDays(today, -365)) back(P, "วันเริ่มไม่ถูกต้อง", true);
  if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires < starts)) back(P, "วันหมดอายุต้องไม่ก่อนวันเริ่ม", true);
  if (kind === "time" && !expires) back(P, "แพ็กแบบเหมาช่วงเวลาต้องมีวันหมดอายุ", true);
  const { data, error } = await db.rpc("add_own_pack", {
    p_trainer: me.id,
    p_row: { client_id: clientId, member_name: name, member_phone: phone, title, sessions: sessions ?? "", price_satang: Math.round(Number(priceRaw || 0) * 100), starts_on: starts, expires_on: expires, note: text(formData.get("note"), 300), renewed_from: UUID.test(renewOf) ? renewOf : "" },
  });
  if (error) back(P, missing(error.message) ? NOT_READY : seatError(error.message) ?? "บันทึกไม่สำเร็จ ลองอีกครั้ง", true);
  const k = data as { id: string };
  if (UUID.test(renewOf)) await db.from("own_packs").update({ status: "finished" }).eq("id", renewOf).eq("trainer_id", me.id).eq("status", "active").lt("expires_on", starts);
  if (clientId) notify({ userId: clientId, kind: "own_pack", title: `${me.full_name || "โค้ช"} บันทึกแพ็กเทรนของคุณแล้ว`, body: `${title}${sessions ? ` · ${sessions} ครั้ง` : ""}${expires ? ` · ถึง ${expires}` : ""}`, link: "/client/forms", key: `own-pack:${k.id}` });
  revalidatePath("/trainer/members");
  if (formData.get("with_receipt") === "on" && priceRaw) {
    const q = new URLSearchParams({ buyer: name, desc: `${title}${sessions ? ` ${sessions} ครั้ง` : ""}`, price: priceRaw, ...(clientId ? { client: clientId } : {}), pack: k.id });
    redirect(`/trainer/receipts/new?${q}`);
  }
  back(`/trainer/members/${k.id}`, UUID.test(renewOf) ? "ต่ออายุแล้ว" : "เพิ่มสมาชิกแล้ว");
}

/** one session used, signed by the member on the trainer's phone (or not signed, if the trainer chose so) */
export async function useOwnPack(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("pack_id") ?? "");
  if (!UUID.test(id)) back("/trainer/members", "ไม่พบแพ็ก", true);
  const P = `/trainer/members/${id}`;
  const skip = formData.get("no_sign") === "on";
  const strokes = cleanStrokes(formData.get("strokes"));
  const signer = text(formData.get("signer_name"), 120);
  if (!skip && (!strokes || !signer)) back(P, "ให้สมาชิกเซ็นในกรอบและใส่ชื่อ (หรือติ๊ก 'ไม่ให้เซ็นครั้งนี้')", true);
  const { error } = await createAdminClient().rpc("use_own_pack", { p_pack: id, p_trainer: me.id, p_signer: skip ? "" : signer, p_strokes: skip ? "" : strokes, p_note: text(formData.get("note"), 200) });
  if (error) {
    const m = error.message;
    back(P, missing(m) ? NOT_READY : /used_up/.test(m) ? "แพ็กนี้ใช้ครบแล้ว ต่ออายุได้เลย" : /expired/.test(m) ? "แพ็กนี้หมดอายุแล้ว ต่ออายุได้เลย" : /not_active/.test(m) ? "แพ็กนี้ไม่ได้ใช้งานอยู่" : "บันทึกไม่สำเร็จ ลองอีกครั้ง", true);
  }
  revalidatePath(P);
  revalidatePath("/trainer/members");
  back(P, skip ? "ตัด 1 ครั้งแล้ว" : "ตัด 1 ครั้งแล้ว สมาชิกลงชื่อเรียบร้อย");
}

export async function undoOwnPackUse(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("pack_id") ?? ""), use = String(formData.get("use_id") ?? "");
  const { error } = await createAdminClient().rpc("undo_own_pack_use", { p_use: UUID.test(use) ? use : "00000000-0000-0000-0000-000000000000", p_trainer: me.id });
  back(`/trainer/members/${UUID.test(id) ? id : ""}`, error ? (/same_day/.test(error.message) ? "ยกเลิกได้เฉพาะวันเดียวกัน" : "ยกเลิกไม่สำเร็จ") : "ยกเลิกการตัดครั้งแล้ว", !!error);
}

export async function cancelOwnPack(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("pack_id") ?? "");
  if (!UUID.test(id)) back("/trainer/members", "ไม่พบแพ็ก", true);
  await createAdminClient().from("own_packs").update({ status: "canceled" }).eq("id", id).eq("trainer_id", me.id).eq("status", "active");
  revalidatePath("/trainer/members");
  back("/trainer/members", "ยกเลิกแพ็กแล้ว ประวัติยังอยู่");
}
