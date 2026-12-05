import "server-only";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { safePath } from "@/lib/safe-path";
import type { Profile } from "@/types/db";

/**
 * Admin back office: pages and actions check the admin role first, then use the secret key
 * (there are no admin RLS policies, so a browser session never gets admin access).
 */
export async function requireAdmin(): Promise<{ admin: Profile; db: ReturnType<typeof createAdminClient> }> {
  const admin = await requireRole("admin");
  return { admin, db: createAdminClient() };
}

export type AuditTarget = "user" | "payment" | "payout" | "package" | "subscription" | "data_request" | "breach" | "setting" | "gym" | "review" | "visit" | "quest" | "campaign" | "partner" | "voucher" | "ad" | "fitness" | "data" | "wellness" | "ai_image";

/** Append-only log of every admin change and every look at health data (PDPA) */
export async function audit(
  db: ReturnType<typeof createAdminClient>,
  adminId: string,
  action: string,
  targetType: AuditTarget,
  targetId: string | null,
  detail: Record<string, unknown> = {},
) {
  const { error } = await db.from("admin_audit").insert({ admin_id: adminId, action, target_type: targetType, target_id: targetId, detail });
  if (error) console.error("[admin] audit write failed", error.message);
  return !error;
}

export const AUDIT_LABEL: Record<string, string> = {
  update_profile: "แก้ข้อมูลผู้ใช้",
  view_kyc_doc: "เปิดดูเอกสารเทรนเนอร์ (บัตร/สมุดบัญชี/ใบรับรอง)",
  transfer_approved: "ยืนยันรับเงินโอน (เปิดใช้รายการ)",
  transfer_rejected: "ส่งสลิปโอนเงินกลับ",
  transfer_account: "แก้บัญชีรับเงินโอน/QR",
  profile_request_approved: "อนุมัติการแก้โปรไฟล์/บัญชีรับเงิน",
  profile_request_rejected: "ไม่อนุมัติการแก้โปรไฟล์/บัญชีรับเงิน",
  suspend: "ระงับบัญชี",
  unsuspend: "ยกเลิกการระงับ",
  assign_trainer: "เปลี่ยนเทรนเนอร์",
  extend_subscription: "เพิ่มวันใช้งาน",
  cancel_subscription: "ยกเลิกแพ็กเกจ",
  refund_payment: "บันทึกการคืนเงิน",
  payout_paid: "ยืนยันโอนเงินให้เทรนเนอร์",
  payout_failed: "ตีกลับคำขอถอนเงิน",
  save_package: "แก้แพ็กเกจ",
  create_package: "เพิ่มแพ็กเกจ",
  new_invite_code: "ออกรหัสเชิญใหม่",
  view_health: "เปิดดูข้อมูลสุขภาพ",
  approve_trainer: "อนุมัติเทรนเนอร์",
  approval_email: "ส่งอีเมลแจ้งอนุมัติอีกครั้ง",
  reject_trainer: "ไม่อนุมัติเทรนเนอร์",
  set_terms: "ตั้งเงื่อนไขพิเศษเทรนเนอร์",
  clear_terms: "ยกเลิกเงื่อนไขพิเศษ",
  erase_user: "ลบข้อมูลส่วนตัว (PDPA)",
  data_request_done: "ปิดคำขอใช้สิทธิ PDPA",
  data_request_rejected: "ปฏิเสธคำขอใช้สิทธิ PDPA",
  breach_logged: "บันทึกเหตุข้อมูลรั่วไหล",
  breach_pdpc: "แจ้ง สคส. แล้ว",
  breach_users: "แจ้งผู้ใช้ที่ได้รับผลกระทบแล้ว",
  breach_close: "ปิดเหตุข้อมูลรั่วไหล",
  feature_on: "เปิดฟีเจอร์",
  feature_off: "ปิดฟีเจอร์",
  set_pricing: "ตั้งราคาและค่าธรรมเนียม",
  create_gym: "เพิ่มยิม",
  update_gym: "แก้ข้อมูลยิม",
  hide_gym: "ซ่อนยิม",
  show_gym: "แสดงยิม",
  gym_partner_on: "เปิดขายในแอป (ยิม)",
  gym_partner_off: "ปิดขายในแอป (ยิม)",
  gym_staff_add: "เพิ่มทีมงานยิม",
  gym_staff_remove: "เอาทีมงานยิมออก",
  gym_order_refund: "บันทึกคืนเงิน (ยิม)",
  gym_bank_approved: "อนุมัติบัญชีรับเงินของยิม",
  gym_bank_rejected: "ไม่อนุมัติบัญชีรับเงินของยิม",
  view_bank_account: "เปิดดูเลขบัญชีเพื่อโอน",
  view_id_docs: "เปิดดูบัตรประชาชนเทรนเนอร์",
  id_verified: "ยืนยันตัวตนเทรนเนอร์",
  id_rejected: "ส่งยืนยันตัวตนกลับให้แก้",
  onsite_price_set: "ตั้งราคาพิเศษเทรนที่ยิม",
  onsite_price_clear: "ยกเลิกราคาพิเศษเทรนที่ยิม",
  onsite_refund: "คืนครั้งที่ไม่ได้ใช้ (เทรนที่ยิม)",
  pack_extend_approved: "อนุมัติขยายเวลาแพ็ก (ลูกค้าป่วย/บาดเจ็บ)", pack_extend_rejected: "ไม่อนุมัติขยายเวลาแพ็ก", pack_refund_rejected: "ไม่อนุมัติคืนเงินแพ็ก (เปลี่ยนใจ)", view_medical_doc: "เปิดดูใบรับรองแพทย์ของลูกค้า",
  onsite_extend: "ขยายวันหมดอายุแพ็ก",
  onsite_dispute: "ตัดสินข้อโต้แย้ง (เทรนที่ยิม)",
  review_hide: "ซ่อนรีวิวเทรนเนอร์",
  review_show: "แสดงรีวิวเทรนเนอร์อีกครั้ง",
  visit_ok: "นับเช็คอินที่ถูกพักไว้",
  visit_void: "ไม่นับเช็คอินที่ถูกพักไว้",
  quest_add: "เพิ่มภารกิจ",
  quest_on: "เปิดภารกิจ",
  quest_off: "ปิดภารกิจ",
  sponsor_quest_add: "เพิ่มภารกิจสปอนเซอร์",
  campaign_add: "สร้างแคมเปญ",
  campaign_on: "เปิดแคมเปญ",
  campaign_off: "หยุดแคมเปญ",
  partner_add: "เพิ่มพาร์ทเนอร์",
  partner_on: "เปิดพาร์ทเนอร์",
  partner_off: "ปิดพาร์ทเนอร์",
  voucher_add: "สร้างโค้ดส่วนลด",
  voucher_on: "เปิดโค้ดส่วนลด",
  voucher_off: "ปิดโค้ดส่วนลด",
  ad_approve: "อนุมัติโฆษณา",
  ad_reject: "ไม่อนุมัติโฆษณา",
  ad_stop: "ยกเลิกโฆษณาที่กำลังแสดง",
  ad_hold: "หยุดโฆษณาชั่วคราว",
  ad_release: "ให้โฆษณาแสดงต่อ",
  ad_edit: "แก้ไขโฆษณา",
  promo_graphic_on: "ใส่รูปกราฟิกการ์ดโปรโมชัน",
  ad_graphic_approve: "อนุมัติรูปโฆษณาที่เจ้าของส่ง",
  ad_graphic_reject: "ไม่อนุมัติรูปโฆษณาที่เจ้าของส่ง",
  promo_graphic_off: "เอารูปกราฟิกการ์ดโปรโมชันออก",
  exercise_ok: "คลังท่าฝึก: ตรวจแล้ว",
  exercise_reopen: "คลังท่าฝึก: เปิดกลับ",
  exercise_hide: "คลังท่าฝึก: ซ่อน",
  exercise_rename: "คลังท่าฝึก: แก้ชื่อ",
  exercise_merge: "คลังท่าฝึก: รวมท่าที่ซ้ำ",
  export_revenue: "ดาวน์โหลดรายงานรายได้ (CSV)",
  case_open: "เปิดแฟ้มคดี",
  case_note: "บันทึกในแฟ้มคดี",
  case_close: "ปิดแฟ้มคดี",
  move_clients: "ย้ายลูกค้าไปเทรนเนอร์คนใหม่",
  cancel_sessions: "ยกเลิกนัดที่ยิมของเทรนเนอร์",
  data_stepup: "ยืนยันรหัสผ่านเพื่อแก้ข้อมูล",
  data_stepup_failed: "ยืนยันรหัสผ่านไม่ผ่าน (แก้ข้อมูล)",
  data_edit: "แก้ข้อมูล",
  data_revert: "ย้อนการแก้ข้อมูล",
  data_email: "เปลี่ยนอีเมลเข้าระบบ",
  self_edit_revert: "ย้อนสิ่งที่เทรนเนอร์/ยิมแก้เอง",
  wellness_add: "Wellness: เพิ่มผู้ให้บริการ",
  wellness_edit: "Wellness: แก้ข้อมูลผู้ให้บริการ",
  wellness_service: "Wellness: เพิ่ม/แก้บริการ",
  wellness_hours: "Wellness: เวลาเปิด",
  wellness_booking: "Wellness: ปิด/ยกเลิกนัด",
  wellness_invoice: "Wellness: ออกใบแจ้งหนี้",
  wellness_paid: "Wellness: บันทึกรับชำระ",
  wellness_void: "Wellness: ยกเลิกใบแจ้งหนี้",
  ai_image_generate: "ภาพ AI: สร้างจากข้อความ",
  ai_image_edit: "ภาพ AI: แก้จากภาพอ้างอิง",
  ai_image_approve: "ภาพ AI: อนุมัติ",
  ai_image_reject: "ภาพ AI: ไม่ผ่าน",
  ai_image_archive: "ภาพ AI: เก็บเข้ากรุ",
  ai_image_restore: "ภาพ AI: นำกลับมาใช้",
  ai_image_delete: "ภาพ AI: ลบภาพร่าง",
  ai_image_slot: "ภาพ AI: ใส่ในแอป",
  ai_image_unslot: "ภาพ AI: เอาออกจากแอป",
  ai_image_campaign: "ภาพ AI: ใช้เป็นแบนเนอร์แคมเปญ",
};

/** Only admin pages may be the "back" target of an admin form */
export function backTo(raw: FormDataEntryValue | null, fallback = "/admin") {
  return safePath(raw, "/admin")?.split("?")[0] ?? fallback;
}

/** Redirect back with a one-line result shown by <AdminNotice> */
export function done(back: string, message: string, isError = false): never {
  redirect(`${back}?${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
