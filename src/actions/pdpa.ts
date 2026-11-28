"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit, done, requireAdmin } from "@/lib/admin";
import { sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";

const BACK = "/admin/pdpa";
const id = z.uuid();
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Close a data-subject request; the person is told by email (best effort) */
export async function adminResolveDataRequest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const reqId = str(formData, "id");
  const status = str(formData, "status");
  const resolution = str(formData, "resolution").slice(0, 1000);
  if (!id.safeParse(reqId).success || !["done", "rejected"].includes(status)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  if (resolution.length < 3) done(BACK, "เขียนผลการดำเนินการหรือเหตุผลที่ปฏิเสธ (ผู้ใช้จะเห็นข้อความนี้)", true);
  const { data: row } = await db
    .from("data_requests")
    .update({ status, resolution, resolved_at: new Date().toISOString(), resolved_by: admin.id })
    .eq("id", reqId)
    .eq("status", "open")
    .select("user_id, kind")
    .maybeSingle();
  if (!row) done(BACK, "คำขอนี้ปิดไปแล้ว", true);
  await audit(db, admin.id, status === "done" ? "data_request_done" : "data_request_rejected", "data_request", reqId, { kind: row.kind, user_id: row.user_id });
  const { data: u } = await db.auth.admin.getUserById(row.user_id);
  const to = u?.user?.email;
  if (to && !to.endsWith("@invalid.local")) {
    const text = `คำขอเรื่องข้อมูลส่วนตัวของคุณ${status === "done" ? "ดำเนินการเรียบร้อยแล้ว" : "ไม่สามารถดำเนินการได้"}\n\n${resolution}\n\nดูรายละเอียด: ${siteUrl().replace(/\/+$/, "")}/login`;
    await sendEmail({ to, subject: "ผลคำขอเรื่องข้อมูลส่วนตัว | ฟิตเป้า", text, html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>` });
  }
  revalidatePath(BACK);
  done(BACK, status === "done" ? "ปิดคำขอแล้ว และแจ้งผู้ใช้ทางอีเมล" : "บันทึกการปฏิเสธแล้ว และแจ้งผู้ใช้ทางอีเมล");
}

const breachSchema = z.object({
  detected_at: z.string().min(10, "ใส่เวลาที่ทราบเหตุ"),
  summary: z.string().trim().min(5, "อธิบายเหตุการณ์").max(2000),
  data_kinds: z.string().trim().max(500),
  affected_count: z.string().trim().regex(/^\d{0,9}$/, "จำนวนคนเป็นตัวเลข"),
  risk: z.enum(["none", "risk", "high"], { error: "เลือกระดับความเสี่ยง" }),
});

export async function adminLogBreach(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const parsed = breachSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) done(BACK, parsed.error.issues[0]?.message ?? "ข้อมูลไม่ครบ", true);
  const b = parsed.data;
  // datetime-local has no zone: the admin types Bangkok time
  const detected = new Date(`${b.detected_at}${b.detected_at.length === 16 ? ":00" : ""}+07:00`);
  if (Number.isNaN(detected.getTime()) || detected.getTime() > Date.now() + 60_000) done(BACK, "เวลาที่ทราบเหตุไม่ถูกต้อง", true);
  const { data, error } = await db
    .from("data_breaches")
    .insert({ detected_at: detected.toISOString(), summary: b.summary, data_kinds: b.data_kinds || null, affected_count: b.affected_count ? Number(b.affected_count) : null, risk: b.risk, created_by: admin.id })
    .select("id")
    .single();
  if (error) done(BACK, error.message, true);
  await audit(db, admin.id, "breach_logged", "breach", data.id, { risk: b.risk });
  revalidatePath("/admin", "layout");
  done(BACK, b.risk === "none" ? "บันทึกเหตุการณ์แล้ว" : "บันทึกเหตุการณ์แล้ว ต้องแจ้ง สคส. ภายใน 72 ชั่วโมงนับจากเวลาที่ทราบเหตุ");
}

export async function adminUpdateBreach(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const breachId = str(formData, "id");
  const step = str(formData, "step");
  if (!id.safeParse(breachId).success || !["pdpc", "users", "close"].includes(step)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  const now = new Date().toISOString();
  const actions = str(formData, "actions").slice(0, 2000);
  if (step === "close" && actions.length < 5) done(BACK, "สรุปสิ่งที่แก้ไขก่อนปิดเหตุการณ์", true);
  const patch = step === "pdpc" ? { pdpc_notified_at: now } : step === "users" ? { users_notified_at: now } : { closed_at: now, actions };
  const { error } = await db.from("data_breaches").update(patch).eq("id", breachId).is("closed_at", null);
  if (error) done(BACK, error.message, true);
  await audit(db, admin.id, `breach_${step}`, "breach", breachId, {});
  revalidatePath("/admin", "layout");
  done(BACK, step === "pdpc" ? "บันทึกว่าแจ้ง สคส. แล้ว" : step === "users" ? "บันทึกว่าแจ้งผู้ใช้แล้ว" : "ปิดเหตุการณ์แล้ว");
}
