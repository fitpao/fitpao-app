"use server";

import { revalidatePath } from "next/cache";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { decideRequest } from "@/lib/coach-data";
import { notify } from "@/lib/notify-onsite";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/**
 * A trainer's change to their page, payout account or session price: the admin approves or turns it down (with the reason).
 * The admin never writes the account themselves; approving makes the trainer's own entry the payout account.
 */
export async function adminDecideProfileRequest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/profile-requests");
  const id = str(formData, "id");
  const outcome = str(formData, "outcome");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id) || !["approved", "rejected"].includes(outcome)) done(back, "ข้อมูลไม่ถูกต้อง", true);
  // an applicant's payout account goes with the application (approved on the user's page)
  const { data: who } = await db.from("coach_profile_requests").select("trainer:profiles!coach_profile_requests_trainer_id_fkey(approved_at)").eq("id", id).maybeSingle();
  const t = (Array.isArray(who?.trainer) ? who?.trainer[0] : who?.trainer) as { approved_at: string | null } | null | undefined;
  if (!t?.approved_at) done(back, "เทรนเนอร์ยังรออนุมัติ บัญชีนี้อนุมัติพร้อมใบสมัครที่หน้าผู้ใช้", true);
  const r = await decideRequest(db, admin.id, id, outcome as "approved" | "rejected", note || null);
  if (!r.ok) done(back, r.error ?? "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, `profile_request_${outcome}`, "user", r.trainerId ?? null, { request: id, kind: r.kind, note: note || undefined, ...(r.price ?? {}) });
  revalidatePath("/admin", "layout");
  const approved = r.kind === "bank" ? "อนุมัติบัญชีรับเงินแล้ว การถอนครั้งต่อไปเข้าบัญชีนี้"
    : r.kind === "price" ? "อนุมัติราคาใหม่แล้ว เป็นราคาพิเศษของเทรนเนอร์ ใช้กับแพ็กที่ขายหลังจากนี้"
    : r.kind === "online_price" ? "อนุมัติราคาเทรนออนไลน์แล้ว ลูกค้าของโค้ชคนนี้จ่ายราคาใหม่ตั้งแต่การซื้อหรือต่ออายุครั้งถัดไป"
    : "อนุมัติแล้ว หน้าโปรไฟล์ของเทรนเนอร์เปลี่ยนแล้ว";
  done(back, outcome === "approved" ? approved : "ส่งเหตุผลให้เทรนเนอร์แล้ว");
}

/**
 * Set a coach back to the standard online prices (README 6.31), e.g. after a complaint: their clients pay the package
 * prices from the next purchase. Payments already made keep their amount. The coach is told why.
 */
export async function adminClearCoachPrices(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "trainer_id");
  const back = `/admin/users/${UUID.test(id) ? id : ""}`;
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done("/admin/users", "ข้อมูลไม่ถูกต้อง", true);
  if (!note) done(back, "ใส่เหตุผล (เทรนเนอร์เห็น)", true);
  const { data: before } = await db.from("coach_package_prices").select("package_id, price_satang").eq("trainer_id", id);
  const { error } = await db.from("coach_package_prices").delete().eq("trainer_id", id);
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "coach_prices_clear", "user", id, { before, note });
  notify({ userId: id, kind: "profile_rejected", link: "/trainer/prices", key: `coach-prices-clear:${id}:${Date.now()}`, title: "ราคาเทรนออนไลน์ของคุณกลับเป็นราคากลาง", body: `เหตุผล: ${note} · ขอปรับใหม่พร้อมหลักฐานได้ที่ ราคาค่าเทรน` });
  revalidatePath("/admin", "layout");
  done(back, "กลับไปใช้ราคากลางแล้ว ลูกค้าจ่ายราคากลางตั้งแต่การซื้อครั้งถัดไป");
}
