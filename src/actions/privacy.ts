"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, getMyCoach, homePathFor, requireRole } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import type { Profile } from "@/types/db";

/** the PDPA page of the signed-in account */
const pagePath = (p: Profile) => `${homePathFor(p.role)}/account/privacy`;
const back = (p: Profile, msg: string, isError = false): never =>
  redirect(`${pagePath(p)}?${isError ? "error" : "ok"}=${encodeURIComponent(msg)}`);

async function me() {
  const p = await getCurrentProfile();
  if (!p || p.role === "admin") redirect("/login");
  if (p.suspended_at) redirect("/suspended");
  return p;
}

/** tell the privacy contact that a request is waiting (best effort; the admin page lists it either way) */
async function notifyDpo(kind: string, p: Profile) {
  const to = process.env.DPO_EMAIL || process.env.CONTACT_EMAIL;
  if (!to) return;
  const url = `${siteUrl().replace(/\/+$/, "")}/admin/pdpa`;
  const text = `มีคำขอใช้สิทธิ PDPA ใหม่ (${kind}) จาก ${p.full_name || p.id}\nต้องตอบภายใน 30 วัน: ${url}`;
  await sendEmail({ to, subject: `[ฟิตเป้า] คำขอ PDPA ใหม่: ${kind}`, text, html: `<p>${text.replace(/\n/g, "<br>")}</p>` });
}

/**
 * Withdraw the health consent: the files in medical-docs go first (doctor's notes, lab files),
 * then the database deletes the intake and athlete health records and marks the consent withdrawn.
 */
export async function withdrawHealthConsent(formData: FormData) {
  const p = await requireRole("client");
  if (String(formData.get("confirm") ?? "").trim() !== "ถอน") back(p, "พิมพ์คำว่า ถอน เพื่อยืนยัน", true);
  const db = createAdminClient();
  for (let page = 0; page < 20; page++) {
    const { data } = await db.storage.from("medical-docs").list(p.id, { limit: 100 });
    const paths = (data ?? []).filter((f) => f.id).map((f) => `${p.id}/${f.name}`);
    if (!paths.length) break;
    const { error } = await db.storage.from("medical-docs").remove(paths);
    if (error) back(p, `ลบไฟล์เอกสารแพทย์ไม่สำเร็จ: ${error.message} ลองใหม่อีกครั้ง`, true);
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_health_consent");
  if (error) back(p, error.message, true);
  const coach = await getMyCoach(p.id);
  if (coach)
    await supabase.from("messages").insert({
      relationship_id: coach.id, sender_id: p.id,
      body: "ฉันถอนความยินยอมข้อมูลสุขภาพแล้ว แบบประเมินสุขภาพถูกลบ ถ้าจะให้โค้ชวางแผนต่อ ฉันจะกรอกแบบประเมินใหม่",
    });
  revalidatePath("/client", "layout");
  back(p, "ถอนความยินยอมแล้ว ข้อมูลสุขภาพถูกลบเรียบร้อย กรอกแบบประเมินใหม่ได้ทุกเมื่อถ้าต้องการให้โค้ชวางแผนต่อ");
}

/** Ask to close the account and erase personal data (the admin erases it within 30 days) */
export async function requestDeletion(formData: FormData) {
  const p = await me();
  if (String(formData.get("confirm") ?? "").trim() !== "ลบ") back(p, "พิมพ์คำว่า ลบ เพื่อยืนยัน", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_data_action", { p_kind: "delete", p_details: String(formData.get("details") ?? "").slice(0, 1000) || null });
  if (error) back(p, error.message, true);
  await notifyDpo("ลบบัญชี", p);
  revalidatePath(pagePath(p));
  back(p, "ส่งคำขอลบบัญชีแล้ว ทีมงานจะดำเนินการและแจ้งผลทางอีเมลภายใน 30 วัน ยกเลิกคำขอได้จนกว่าจะลบ");
}

/** Ask to correct data, or object to / restrict how it is used */
export async function requestDataRight(formData: FormData) {
  const p = await me();
  const kind = String(formData.get("kind"));
  const details = String(formData.get("details") ?? "").trim();
  if (!["correct", "object", "other"].includes(kind)) back(p, "เลือกประเภทคำขอ", true);
  if (details.length < 5) back(p, "อธิบายสิ่งที่ต้องการสั้น ๆ", true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_data_action", { p_kind: kind, p_details: details.slice(0, 1000) });
  if (error) back(p, error.message, true);
  await notifyDpo(kind === "correct" ? "แก้ไขข้อมูล" : kind === "object" ? "คัดค้าน/ระงับการใช้" : "อื่น ๆ", p);
  revalidatePath(pagePath(p));
  back(p, "ส่งคำขอแล้ว ทีมงานจะตอบภายใน 30 วัน");
}

export async function cancelDataRequest(formData: FormData) {
  const p = await me();
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_data_request", { p_id: String(formData.get("id")) });
  if (error) back(p, error.message, true);
  revalidatePath(pagePath(p));
  back(p, "ยกเลิกคำขอแล้ว");
}
