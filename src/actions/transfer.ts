"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPaymentEvent } from "@/lib/payments/service";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { notify } from "@/lib/notify-onsite";
import { formatTHB } from "@/lib/format";
import { approveSlip, findTransferTarget } from "@/lib/transfer-data";
import { cleanAccount, imageKind, isThaiQr, SLIP_MAX_BYTES, slipPathOk, TRANSFER_KIND_LABEL } from "@/lib/transfer";

/**
 * Paying by transfer (README 6.63). The payer's slip and cancel; the admin's approve, send back and account.
 * Everything is checked here on the server: who owns the purchase, that it still waits for money, that the slip is a
 * picture in the payer's own folder. Approving goes through applyPaymentEvent() like a gateway's webhook.
 */

const page = (id: string) => `/pay/transfer/${id}`;
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** the payer sends the slip they uploaded (to pay-slips/{their id}/…); a newer slip replaces one still waiting */
export async function submitTransferSlip(formData: FormData) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = String(formData.get("target_id") ?? "");
  if (!isId(id)) redirect("/");
  const db = createAdminClient();
  const target = await findTransferTarget(id, db);
  if (!target || target.ownerId !== me.id) redirect("/");
  if (target.state !== "pending") redirect(`${page(id)}?e=closed`);

  const path = String(formData.get("slip_path") ?? "");
  if (!slipPathOk(path, me.id)) redirect(`${page(id)}?e=file`);
  // read the file back: a real picture by its bytes, not too big, and its fingerprint (the same slip twice is shown to the admin)
  const { data: blob, error } = await db.storage.from("pay-slips").download(path);
  if (error || !blob) redirect(`${page(id)}?e=file`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length === 0 || bytes.length > SLIP_MAX_BYTES || !imageKind(bytes.slice(0, 16))) {
    await db.storage.from("pay-slips").remove([path]);
    redirect(`${page(id)}?e=file`);
  }
  const sha = createHash("sha256").update(bytes).digest("hex");

  const when = String(formData.get("transferred_at") ?? "");
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when) ? new Date(`${when}:00+07:00`) : null;
  const transferredAt = at && !Number.isNaN(at.getTime()) && at.getTime() <= Date.now() + 10 * 60_000 && at.getTime() > Date.now() - 60 * 86_400_000 ? at.toISOString() : null;

  // one slip waits per purchase: the one before is replaced (kept for the record)
  await db.from("transfer_slips").update({ status: "replaced" }).eq("kind", target.kind).eq("target_id", id).eq("status", "submitted");
  const { error: insErr } = await db.from("transfer_slips").insert({
    kind: target.kind, target_id: id, payer_id: me.id, amount_satang: target.amountSatang,
    slip_path: path, slip_sha256: sha, transferred_at: transferredAt, note: text(formData, "note", 300) || null, status: "submitted",
  });
  if (insErr) {
    console.error("[transfer] slip not saved", insErr.message);
    redirect(`${page(id)}?e=save`);
  }

  // the admins see it on หลังบ้าน → รับโอนเงิน (and get a notice)
  const { data: admins } = await db.from("profiles").select("id").eq("role", "admin").is("suspended_at", null).limit(20);
  notify(...(admins ?? []).map((a) => ({
    userId: a.id as string, kind: "slip", link: "/admin/transfers", key: `slip:${id}:${sha.slice(0, 12)}:${a.id}`,
    title: `สลิปใหม่ ${formatTHB(target.amountSatang)}`, body: `${TRANSFER_KIND_LABEL[target.kind]}: ${target.title} · ${me.full_name || "ผู้ใช้"}`,
  })));
  revalidatePath("/admin", "layout");
  redirect(`${page(id)}?sent=1`);
}

/** the payer gives up a purchase they haven't paid (not once a slip waits: then the admin decides) */
export async function cancelTransfer(formData: FormData) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = String(formData.get("target_id") ?? "");
  if (!isId(id)) redirect("/");
  const db = createAdminClient();
  const target = await findTransferTarget(id, db);
  if (!target || target.ownerId !== me.id) redirect("/");
  if (target.state !== "pending") redirect(target.back);
  const { count } = await db.from("transfer_slips").select("id", { count: "exact", head: true }).eq("target_id", id).eq("status", "submitted");
  if (count) redirect(`${page(id)}?e=waiting`);
  await applyPaymentEvent({ provider: "transfer", paymentId: id, providerRef: `transfer_${id}`, status: "failed", raw: { canceled_by: me.id, at: new Date().toISOString() } });
  redirect(`${target.back}?status=canceled`);
}

/** the admin saw the money in the account: the purchase starts */
export async function adminApproveTransfer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/transfers");
  const slipId = String(formData.get("slip_id") ?? "");
  if (!isId(slipId)) done(back, "ไม่พบสลิป", true);
  const r = await approveSlip(slipId, admin.id, db);
  if (!r.ok) done(back, r.error, true);
  await audit(db, admin.id, "transfer_approved", "payment", r.target.id, { slip_id: slipId, kind: r.target.kind, amount_satang: r.target.amountSatang, payer_id: r.target.ownerId });
  notify({ userId: r.target.ownerId, kind: "paid", title: "ยืนยันการโอนเงินแล้ว", body: `${r.target.title} · ${formatTHB(r.target.amountSatang)} เริ่มใช้ได้เลย`, link: r.target.back, key: `slip-ok:${slipId}` });
  revalidatePath("/admin", "layout");
  done(back, `ยืนยันแล้ว: ${r.target.title} ${formatTHB(r.target.amountSatang)}`);
}

/** the slip doesn't match (amount, account, unreadable…): back to the payer with the reason; the purchase still waits */
export async function adminRejectTransfer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/transfers");
  const slipId = String(formData.get("slip_id") ?? "");
  const reason = text(formData, "reason", 300);
  if (!isId(slipId)) done(back, "ไม่พบสลิป", true);
  if (reason.length < 3) done(back, "ใส่เหตุผลให้ผู้โอนทราบ", true);
  const { data: rows } = await db.from("transfer_slips").update({ status: "rejected", reject_reason: reason, reviewed_by: admin.id, reviewed_at: new Date().toISOString() })
    .eq("id", slipId).eq("status", "submitted").select("target_id, payer_id, amount_satang");
  const s = rows?.[0];
  if (!s) done(back, "สลิปนี้ตรวจไปแล้ว", true);
  await audit(db, admin.id, "transfer_rejected", "payment", s.target_id as string, { slip_id: slipId, reason });
  notify({ userId: s.payer_id as string, kind: "slip", title: "สลิปยังไม่ผ่าน", body: reason, link: page(s.target_id as string), key: `slip-no:${slipId}` });
  revalidatePath("/admin", "layout");
  done(back, "ส่งกลับให้ผู้โอนแล้ว");
}

/** the account people pay to, and its QR (uploaded to pay-info by the admin's browser; what it says read there too) */
export async function adminSaveTransferAccount(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/transfers");
  const acc = cleanAccount({ bank: formData.get("bank"), accountNo: formData.get("account_no"), accountName: formData.get("account_name") });
  if (!acc.ok) done(back, acc.error, true);
  const qr = String(formData.get("qr") ?? "keep");
  const { data: before } = await db.from("transfer_account").select("account_no, qr_path, qr_payload").eq("id", 1).maybeSingle();
  if (!before) done(back, "ยังไม่ได้รัน SQL 20261218000000_bank_transfer.sql", true);

  let qrPath = before.qr_path as string | null;
  let qrPayload = before.qr_payload as string | null;
  if (qr === "none") [qrPath, qrPayload] = [null, null];
  else if (qr === "new") {
    const path = String(formData.get("qr_path") ?? "");
    if (!/^qr\/[0-9]+-[0-9a-f]{8}\.(png|jpg|webp)$/.test(path)) done(back, "อัปโหลดรูป QR ใหม่ก่อน", true);
    const payload = String(formData.get("qr_payload") ?? "");
    qrPath = path;
    // a QR that reads as a Thai QR also gives each purchase a QR with its amount; otherwise the picture is shown as it is
    qrPayload = isThaiQr(payload) ? payload : null;
  }
  // a new account number with the old QR would send money to the old account: the QR must change with it
  if (qr === "keep" && before.account_no !== acc.accountNo && qrPath) done(back, "เปลี่ยนเลขบัญชีแล้ว ต้องอัปโหลด QR ของบัญชีใหม่ หรือเลือกไม่แสดง QR", true);

  const { error } = await db.from("transfer_account").update({
    bank: acc.bank, account_no: acc.accountNo, account_name: acc.accountName, qr_path: qrPath, qr_payload: qrPayload, updated_at: new Date().toISOString(), updated_by: admin.id,
  }).eq("id", 1);
  if (error) done(back, "บันทึกไม่สำเร็จ", true);
  const oldPic = before.qr_path as string | null;
  if (oldPic && oldPic !== qrPath && !oldPic.startsWith("/")) await db.storage.from("pay-info").remove([oldPic]);
  await audit(db, admin.id, "transfer_account", "setting", null, { bank: acc.bank, account_last4: acc.accountNo.slice(-4), qr: qr, qr_amounts: !!qrPayload });
  revalidatePath("/admin", "layout");
  done(back, "บันทึกบัญชีรับเงินแล้ว");
}
