"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { firstIssue, trainerTermsSchema } from "@/lib/validators";
import { todayISO } from "@/lib/dates";
import { siteUrl } from "@/lib/env";
import { sendEmail, type EmailResult } from "@/lib/email";
import { trainerApprovedEmail } from "@/lib/emails/trainer-approved";
import type { Profile } from "@/types/db";
import { addCaseNote, openCaseFor } from "@/lib/case-data";
import { publishFromApplication } from "@/lib/coach-data";

const id = z.uuid();
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const BUCKETS = ["form-videos", "meal-photos", "body-photos", "medical-docs", "chat-images", "kyc-docs", "coach-photos", "avatars"];

async function targetUser(db: Awaited<ReturnType<typeof requireAdmin>>["db"], userId: string) {
  const { data } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
  return data as Profile | null;
}

// ---------------------------------------------------------------- users
export async function adminUpdateProfile(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const parsed = z
    .object({ full_name: z.string().trim().min(2, "ชื่ออย่างน้อย 2 ตัวอักษร").max(80), phone: z.string().trim().regex(/^$|^[0-9+() -]{6,20}$/, "เบอร์โทรไม่ถูกต้อง") })
    .safeParse({ full_name: str(formData, "full_name"), phone: str(formData, "phone") });
  if (!id.safeParse(userId).success) done(back, "ไม่พบผู้ใช้", true);
  if (!parsed.success) done(back, parsed.error.issues[0].message, true);
  const before = await targetUser(db, userId);
  if (!before) done(back, "ไม่พบผู้ใช้", true);
  if (before.erased_at) done(back, "บัญชีนี้ลบข้อมูลไปแล้ว", true);
  const { error } = await db.from("profiles").update({ full_name: parsed.data.full_name, phone: parsed.data.phone || null }).eq("id", userId);
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "update_profile", "user", userId, { from: { full_name: before.full_name, phone: before.phone }, to: parsed.data });
  revalidatePath("/admin", "layout");
  done(back, "บันทึกแล้ว");
}

/** Suspend = flag in profiles + ban in Supabase Auth (blocks sign-in and token refresh) */
export async function adminSetSuspended(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const suspend = formData.get("suspend") === "true";
  const reason = str(formData, "reason").slice(0, 300);
  if (!id.safeParse(userId).success) done(back, "ไม่พบผู้ใช้", true);
  const user = await targetUser(db, userId);
  if (!user) done(back, "ไม่พบผู้ใช้", true);
  if (user.role === "admin" || userId === admin.id) done(back, "ระงับบัญชีผู้ดูแลระบบจากหน้านี้ไม่ได้", true);
  if (!suspend && user.erased_at) done(back, "บัญชีที่ลบข้อมูลแล้วเปิดใช้อีกไม่ได้", true);
  if (suspend && !reason) done(back, "ใส่เหตุผลที่ระงับ", true);
  // the profile flag first: the database cuts access at once, even for a session that is still valid
  const { error: flagError } = await db.from("profiles").update(suspend ? { suspended_at: new Date().toISOString(), suspended_reason: reason } : { suspended_at: null, suspended_reason: null }).eq("id", userId);
  // lifting a suspension stops here if the flag could not be cleared; a suspension still bans the sign-in
  if (flagError && !suspend) done(back, flagError.message, true);
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: suspend ? "876000h" : "none" });
  if (flagError) {
    await audit(db, admin.id, "suspend", "user", userId, { reason, flag_failed: flagError.message, ban_failed: banError?.message });
    done(back, `ปิดการเข้าสู่ระบบ${banError ? "ไม่สำเร็จ" : "แล้ว"} แต่บันทึกสถานะในแอปไม่สำเร็จ: ${flagError.message}`, true);
  }
  if (banError) {
    await audit(db, admin.id, suspend ? "suspend" : "unsuspend", "user", userId, { reason, ban_failed: banError.message });
    done(back, `${suspend ? "ระงับในแอปแล้ว แต่ปิดการเข้าสู่ระบบไม่สำเร็จ" : "เปิดในแอปแล้ว แต่ปลดการเข้าสู่ระบบไม่สำเร็จ"}: ${banError.message} ลองกดอีกครั้ง`, true);
  }
  await audit(db, admin.id, suspend ? "suspend" : "unsuspend", "user", userId, suspend ? { reason } : {});
  // a trainer's suspension (and lifting it) goes on the case timeline, opening a case if none is open
  if (user.role === "trainer") {
    const caseId = suspend ? await openCaseFor(db, userId, admin.id, str(formData, "category") || "other", reason) : (await db.from("trainer_cases").select("id").eq("trainer_id", userId).eq("status", "open").order("opened_at", { ascending: false }).limit(1).maybeSingle()).data?.id;
    if (caseId) {
      await addCaseNote(db, caseId as string, admin.id, "action", suspend ? `ระงับบัญชี: ${reason}` : `ยกเลิกการระงับ${reason ? `: ${reason}` : ""}`);
      revalidatePath("/admin", "layout");
      done(`/admin/cases/${caseId}`, suspend ? "ระงับบัญชีแล้ว บันทึกในแฟ้มคดี ย้ายลูกค้าและจัดการนัดได้ที่นี่" : "ยกเลิกการระงับแล้ว บันทึกในแฟ้มคดี");
    }
  }
  revalidatePath("/admin", "layout");
  done(back, suspend ? "ระงับบัญชีแล้ว" : "ยกเลิกการระงับแล้ว");
}

export async function adminAssignTrainer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const clientId = str(formData, "client_id");
  const trainerId = str(formData, "trainer_id");
  if (!id.safeParse(clientId).success || (trainerId && !id.safeParse(trainerId).success)) done(back, "ข้อมูลไม่ถูกต้อง", true);
  const { data: prev } = await db.from("coaching_relationships").select("trainer_id").eq("client_id", clientId).eq("status", "active").maybeSingle();
  const { error } = await db.rpc("admin_assign_trainer", { p_client: clientId, p_trainer: trainerId || null });
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "assign_trainer", "user", clientId, { from: prev?.trainer_id ?? null, to: trainerId || null });
  revalidatePath("/admin", "layout");
  done(back, trainerId ? "เปลี่ยนเทรนเนอร์แล้ว" : "นำลูกค้าออกจากเทรนเนอร์แล้ว");
}

export async function adminNewInviteCode(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user || user.role !== "trainer") done(back, "ไม่พบบัญชีเทรนเนอร์", true);
  const { data: code, error } = await db.rpc("generate_invite_code");
  if (error || typeof code !== "string") done(back, error?.message ?? "ออกรหัสไม่สำเร็จ", true);
  await db.from("profiles").update({ invite_code: code }).eq("id", userId);
  await audit(db, admin.id, "new_invite_code", "user", userId, { from: user.invite_code, to: code });
  revalidatePath("/admin", "layout");
  done(back, `รหัสเชิญใหม่ ${code} (รหัสเดิมใช้ไม่ได้แล้ว)`);
}

/** PDPA erasure on request: health and personal data, uploaded files and the sign-in email; payment records stay */
export async function adminEraseUser(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  if (str(formData, "confirm") !== "ลบ") done(back, "พิมพ์คำว่า ลบ เพื่อยืนยัน", true);
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user) done(back, "ไม่พบผู้ใช้", true);
  if (user.role === "admin") done(back, "ลบบัญชีผู้ดูแลระบบจากหน้านี้ไม่ได้", true);

  let files = 0;
  // chat pictures live under the conversation folder, not the user's
  const { data: sent } = await db.from("messages").select("image_path").eq("sender_id", userId).not("image_path", "is", null);
  const chatPaths = (sent ?? []).map((m) => m.image_path as string).filter(Boolean);
  for (let i = 0; i < chatPaths.length; i += 100) await db.storage.from("chat-images").remove(chatPaths.slice(i, i + 100));
  files += chatPaths.length;
  for (const bucket of BUCKETS) {
    for (let page = 0; page < 20; page++) {
      const { data } = await db.storage.from(bucket).list(userId, { limit: 100, offset: page * 100 });
      const paths = (data ?? []).filter((f) => f.id).map((f) => `${userId}/${f.name}`);
      if (!paths.length) break;
      await db.storage.from(bucket).remove(paths);
      files += paths.length;
      if (paths.length < 100) break;
    }
  }
  const { error } = await db.rpc("admin_erase_user", { p_user: userId });
  if (error) done(back, error.message, true);
  // the coach page and change requests (with any sealed account number) go too
  await Promise.all([db.from("coach_profiles").delete().eq("trainer_id", userId), db.from("coach_profile_requests").delete().eq("trainer_id", userId), db.from("coach_package_prices").delete().eq("trainer_id", userId), db.from("pack_requests").delete().eq("client_id", userId)]);
  await db.auth.admin.updateUserById(userId, { email: `deleted+${userId}@invalid.local`, user_metadata: {}, ban_duration: "876000h" });
  await audit(db, admin.id, "erase_user", "user", userId, { role: user.role, files });
  revalidatePath("/admin", "layout");
  done(back, `ลบข้อมูลส่วนตัวแล้ว (ไฟล์ ${files} ไฟล์) เก็บไว้เฉพาะประวัติการชำระเงิน`);
}

// ---------------------------------------------------------------- subscriptions and payments
export async function adminExtendSubscription(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const subId = str(formData, "subscription_id");
  const days = Number(formData.get("days"));
  if (!id.safeParse(subId).success || !Number.isInteger(days) || days < 1 || days > 90) done(back, "เพิ่มได้ 1–90 วัน", true);
  const { data: sub } = await db.from("subscriptions").select("id, client_id, status, current_period_end, upgrade_of").eq("id", subId).maybeSingle();
  if (!sub || sub.status !== "active" || !sub.current_period_end) done(back, "แพ็กเกจนี้ไม่ได้ใช้งานอยู่", true);
  if (sub.upgrade_of) done(back, "เพิ่มวันที่แพ็กหลัก แพ็กอัปเกรดจะเลื่อนตามเอง", true);
  if (new Date(sub.current_period_end).getTime() <= Date.now()) done(back, "แพ็กเกจนี้หมดอายุแล้ว", true);
  const end = new Date(new Date(sub.current_period_end).getTime() + days * 86_400_000).toISOString();
  await db.from("subscriptions").update({ current_period_end: end }).eq("id", subId);
  // a renewal queued after this one moves back by the same days so nothing overlaps
  const { data: later } = await db.from("subscriptions").select("id, current_period_start, current_period_end").eq("client_id", sub.client_id).eq("status", "active").gte("current_period_start", sub.current_period_end);
  for (const l of later ?? [])
    await db.from("subscriptions").update({
      current_period_start: new Date(new Date(l.current_period_start).getTime() + days * 86_400_000).toISOString(),
      current_period_end: new Date(new Date(l.current_period_end).getTime() + days * 86_400_000).toISOString(),
    }).eq("id", l.id);
  // an athlete upgrade on top of this package ends with it
  await db.from("subscriptions").update({ current_period_end: end }).eq("upgrade_of", subId).eq("status", "active");
  await audit(db, admin.id, "extend_subscription", "subscription", subId, { client_id: sub.client_id, days, reason: str(formData, "reason").slice(0, 200) });
  revalidatePath("/admin", "layout");
  done(back, `เพิ่ม ${days} วันแล้ว`);
}

export async function adminCancelSubscription(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const subId = str(formData, "subscription_id");
  if (!id.safeParse(subId).success) done(back, "ไม่พบแพ็กเกจ", true);
  const now = new Date().toISOString();
  const { data: sub } = await db.from("subscriptions").update({ status: "canceled", canceled_at: now }).eq("id", subId).select("client_id").maybeSingle();
  if (!sub) done(back, "ไม่พบแพ็กเกจ", true);
  await db.from("subscriptions").update({ status: "canceled", canceled_at: now }).eq("upgrade_of", subId).in("status", ["active", "pending"]);
  await audit(db, admin.id, "cancel_subscription", "subscription", subId, { client_id: sub.client_id, reason: str(formData, "reason").slice(0, 200) });
  revalidatePath("/admin", "layout");
  done(back, "ยกเลิกแพ็กเกจแล้ว");
}

/** Record a refund made in the payment gateway: the payment stops counting for the coach, its package ends */
export async function adminMarkRefunded(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const paymentId = str(formData, "payment_id");
  if (!id.safeParse(paymentId).success) done(back, "ไม่พบรายการ", true);
  const { data: pay } = await db.from("payments").select("id, status, amount_satang, subscription_id, client_id").eq("id", paymentId).maybeSingle();
  if (!pay || pay.status !== "succeeded") done(back, "คืนเงินได้เฉพาะรายการที่ชำระสำเร็จ", true);
  const { data: changed } = await db.from("payments").update({ status: "refunded" }).eq("id", paymentId).eq("status", "succeeded").select("id");
  if (!changed?.length) done(back, "รายการนี้ถูกบันทึกไปแล้ว", true);
  if (formData.get("end_package") === "on") {
    const now = new Date().toISOString();
    await db.from("subscriptions").update({ status: "canceled", canceled_at: now }).eq("id", pay.subscription_id);
    await db.from("subscriptions").update({ status: "canceled", canceled_at: now }).eq("upgrade_of", pay.subscription_id);
  }
  await audit(db, admin.id, "refund_payment", "payment", paymentId, { amount_satang: pay.amount_satang, client_id: pay.client_id, ended_package: formData.get("end_package") === "on" });
  revalidatePath("/admin", "layout");
  done(back, "บันทึกการคืนเงินแล้ว");
}

/** A trainer's or gym's withdrawal: confirm the bank transfer, or send it back (the amount returns to their balance) */
export async function adminResolvePayout(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const payoutId = str(formData, "payout_id");
  const outcome = str(formData, "outcome");
  const note = str(formData, "note").slice(0, 200);
  if (!id.safeParse(payoutId).success || !["paid", "failed"].includes(outcome)) done(back, "ข้อมูลไม่ถูกต้อง", true);
  if (outcome === "failed" && !note) done(back, "ใส่เหตุผลที่ตีกลับ", true);
  const { data, error } = await db
    .from("payouts")
    .update(outcome === "paid" ? { status: "paid", paid_at: new Date().toISOString(), provider_ref: note || null } : { status: "failed", failure_reason: note })
    .eq("id", payoutId)
    .eq("status", "processing")
    .select("trainer_id, gym_id, amount_satang")
    .maybeSingle();
  if (error || !data) done(back, "รายการนี้ถูกจัดการไปแล้ว", true);
  await audit(db, admin.id, outcome === "paid" ? "payout_paid" : "payout_failed", "payout", payoutId, { trainer_id: data.trainer_id, gym_id: data.gym_id, amount_satang: data.amount_satang, note });
  revalidatePath("/admin", "layout");
  done(back, outcome === "paid" ? "ยืนยันการโอนแล้ว" : `ตีกลับแล้ว ยอดคืนเข้ายอดถอนได้ของ${data.gym_id ? "ยิม" : "เทรนเนอร์"}`);
}

// ---------------------------------------------------------------- packages
const packageSchema = z.object({
  name: z.string().trim().min(2, "ใส่ชื่อแพ็กเกจ").max(60),
  duration_months: z.coerce.number().int().min(1, "1–24 เดือน").max(24, "1–24 เดือน"),
  price_baht: z.coerce.number().min(20, "ราคาขั้นต่ำ ฿20").max(1_000_000),
  description: z.string().trim().max(300),
  features: z.string().max(2000),
  sort_order: z.coerce.number().int().min(0).max(999),
  tier: z.enum(["standard", "athlete"]),
});
export async function adminSavePackage(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/packages");
  const pkgId = str(formData, "package_id");
  const parsed = packageSchema.safeParse(Object.fromEntries(["name", "duration_months", "price_baht", "description", "features", "sort_order", "tier"].map((k) => [k, formData.get(k) ?? ""])));
  if (!parsed.success) done(back, parsed.error.issues[0].message, true);
  const p = parsed.data;
  const row = {
    name: p.name, duration_months: p.duration_months, price_satang: Math.round(p.price_baht * 100), description: p.description || null,
    features: p.features.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 12), sort_order: p.sort_order, tier: p.tier,
    is_active: formData.get("is_active") === "on",
  };
  if (pkgId) {
    if (!id.safeParse(pkgId).success) done(back, "ไม่พบแพ็กเกจ", true);
    const { data: before } = await db.from("packages").select("price_satang, is_active, name, tier, duration_months").eq("id", pkgId).maybeSingle();
    if (!before) done(back, "ไม่พบแพ็กเกจ", true);
    if (before.tier !== row.tier || before.duration_months !== row.duration_months) {
      const { count } = await db.from("subscriptions").select("id", { count: "exact", head: true }).eq("package_id", pkgId);
      if (count) done(back, "แพ็กนี้มีคนซื้อแล้ว เปลี่ยนประเภทหรือระยะเวลาไม่ได้ (จะกระทบสิทธิ์ของลูกค้าเดิม) ให้ปิดขายแล้วสร้างแพ็กใหม่แทน", true);
    }
    const { error } = await db.from("packages").update(row).eq("id", pkgId);
    if (error) done(back, error.message, true);
    await audit(db, admin.id, "save_package", "package", pkgId, { before, after: { name: row.name, price_satang: row.price_satang, is_active: row.is_active } });
  } else {
    const { data, error } = await db.from("packages").insert(row).select("id").single();
    if (error) done(back, error.message, true);
    await audit(db, admin.id, "create_package", "package", data.id, { name: row.name, price_satang: row.price_satang });
  }
  revalidatePath("/admin", "layout");
  revalidatePath("/client/billing");
  done(back, "บันทึกแพ็กเกจแล้ว (ราคาใหม่ใช้กับการซื้อครั้งถัดไป ลูกค้าที่จ่ายแล้วไม่กระทบ)");
}

// ---------------------------------------------------------------- trainer approval
/** Approve a trainer who is waiting: their invite code starts working and they can coach */
export async function adminApproveTrainer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user || user.role !== "trainer") done(back, "ไม่พบบัญชีเทรนเนอร์", true);
  if (user.approved_at) done(back, "อนุมัติไปแล้ว", true);
  if (user.suspended_at) done(back, "ยกเลิกการระงับก่อน แล้วจึงอนุมัติ", true);
  const { data, error } = await db.from("profiles").update({ approved_at: new Date().toISOString(), approved_by: admin.id }).eq("id", userId).is("approved_at", null).select("id");
  if (error || !data?.length) done(back, error?.message ?? "อนุมัติไม่สำเร็จ", true);
  // the public coach page goes up, the payout account sent with the application becomes the payout account,
  // and the ID check done here also counts at the gym (the ID photos are deleted once checked)
  const pub = await publishFromApplication(db, admin.id, userId).catch((e) => {
    console.error("[admin] publish coach page failed", e);
    return { page: false, bank: false, id: false };
  });
  const mail = await emailApproval(db, user);
  await audit(db, admin.id, "approve_trainer", "user", userId, { email: mail.result.status, to: mail.to, reason: "reason" in mail.result ? mail.result.reason : undefined, ...pub });
  revalidatePath("/admin", "layout");
  const extra = [pub.page ? "เปิดหน้าโค้ชแล้ว" : "ยังไม่มีหน้าโค้ช (ไม่พบใบสมัคร)", pub.bank && "ตั้งบัญชีรับเงินแล้ว", pub.id && "ยืนยันตัวตนแล้ว"].filter(Boolean).join(" · ");
  done(back, `อนุมัติแล้ว เทรนเนอร์เริ่มใช้งานและรับลูกค้าได้ทันที · ${extra} · ${mailNotice(mail)}`);
}

/** Tell the trainer by email (best effort: the approval stands even if the email cannot be sent) */
async function emailApproval(db: Awaited<ReturnType<typeof requireAdmin>>["db"], user: Profile): Promise<{ to: string | null; result: EmailResult }> {
  const { data } = await db.auth.admin.getUserById(user.id);
  const to = data?.user?.email ?? null;
  if (!to) return { to, result: { status: "failed", reason: "ไม่พบอีเมลของบัญชีนี้" } };
  const { data: fresh } = await db.from("profiles").select("full_name, invite_code").eq("id", user.id).maybeSingle();
  const msg = trainerApprovedEmail({ name: fresh?.full_name ?? user.full_name, inviteCode: fresh?.invite_code ?? user.invite_code, siteUrl: siteUrl() });
  return { to, result: await sendEmail({ to, ...msg }) };
}
const mailNotice = ({ to, result }: { to: string | null; result: EmailResult }) =>
  result.status === "sent" ? `ส่งอีเมลแจ้งไปที่ ${to} แล้ว` : result.status === "skipped" ? `ยังไม่ได้ส่งอีเมลแจ้ง (${result.reason})` : `ส่งอีเมลแจ้งไม่สำเร็จ: ${result.reason} กด "ส่งอีเมลแจ้งอีกครั้ง" ได้`;

/** Send the approval email again (e.g. the first one failed or the trainer cannot find it) */
export async function adminResendApprovalEmail(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user || user.role !== "trainer" || !user.approved_at || user.suspended_at) done(back, "ส่งได้เฉพาะเทรนเนอร์ที่อนุมัติแล้วและไม่ถูกระงับ", true);
  const mail = await emailApproval(db, user);
  await audit(db, admin.id, "approval_email", "user", userId, { email: mail.result.status, to: mail.to, reason: "reason" in mail.result ? mail.result.reason : undefined });
  revalidatePath("/admin", "layout");
  done(back, mailNotice(mail), mail.result.status === "failed");
}

/** Turn an application down: the account is closed with the reason (they see it when they sign in) */
export async function adminRejectTrainer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const reason = str(formData, "reason").slice(0, 250);
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user || user.role !== "trainer" || user.approved_at) done(back, "ไม่พบใบสมัครที่รออนุมัติ", true);
  if (!reason) done(back, "ใส่เหตุผลที่ไม่อนุมัติ (ผู้สมัครเห็น)", true);
  const { error } = await db.from("profiles").update({ suspended_at: new Date().toISOString(), suspended_reason: `ไม่ผ่านการอนุมัติ: ${reason}` }).eq("id", userId);
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "reject_trainer", "user", userId, { reason });
  revalidatePath("/admin", "layout");
  done(back, "ไม่อนุมัติแล้ว ผู้สมัครเห็นเหตุผลเมื่อเข้าสู่ระบบ");
}

// ---------------------------------------------------------------- per-trainer terms
/** Special fee / payout hold / rank for one trainer; applies to payments made from now on */
export async function adminSaveTerms(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  const user = id.safeParse(userId).success ? await targetUser(db, userId) : null;
  if (!user || user.role !== "trainer") done(back, "ไม่พบบัญชีเทรนเนอร์", true);
  const parsed = trainerTermsSchema.safeParse(Object.fromEntries(["fee_pct", "hold_days", "rank", "rank_mode", "until", "note"].map((k) => [k, formData.get(k) ?? ""])));
  if (!parsed.success) done(back, firstIssue(parsed.error), true);
  const t = parsed.data;
  if (t.until && t.until < todayISO()) done(back, "วันสิ้นสุดต้องเป็นวันนี้หรือหลังจากนี้", true);
  const { data: before } = await db.from("trainer_terms").select("fee_pct, hold_days, rank, rank_mode, until").eq("trainer_id", userId).maybeSingle();
  const row = { trainer_id: userId, fee_pct: t.fee_pct, hold_days: t.hold_days, rank: t.rank, rank_mode: t.rank_mode, until: t.until, note: t.note || null, updated_by: admin.id, updated_at: new Date().toISOString() };
  const { error } = await db.from("trainer_terms").upsert(row);
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "set_terms", "user", userId, { before, after: { fee_pct: t.fee_pct, hold_days: t.hold_days, rank: t.rank, rank_mode: t.rank_mode, until: t.until }, reason: t.note || undefined });
  revalidatePath("/admin", "layout");
  done(back, "บันทึกเงื่อนไขพิเศษแล้ว ใช้กับการชำระเงินครั้งถัดไป (รายการที่จ่ายแล้วไม่เปลี่ยน)");
}

export async function adminClearTerms(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"));
  const userId = str(formData, "user_id");
  if (!id.safeParse(userId).success) done(back, "ไม่พบบัญชี", true);
  const { data: before } = await db.from("trainer_terms").delete().eq("trainer_id", userId).select("fee_pct, hold_days, rank, rank_mode, until").maybeSingle();
  if (!before) done(back, "ไม่มีเงื่อนไขพิเศษ", true);
  await audit(db, admin.id, "clear_terms", "user", userId, { before });
  revalidatePath("/admin", "layout");
  done(back, "กลับไปใช้ค่าธรรมเนียมตามระดับแล้ว");
}
