"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPaymentEvent } from "@/lib/payments/service";
import type { TransferKind } from "@/lib/payments/transfer";
import { notify } from "@/lib/notify-onsite";

const uuid = z.string().uuid();
const KINDS: TransferKind[] = ["payment", "gym", "pack", "ad"];

/** the order a transfer report is about: who pays, how much, and whether it still waits for money */
async function loadOrder(db: ReturnType<typeof createAdminClient>, kind: TransferKind, id: string) {
  if (kind === "payment") {
    const { data } = await db.from("payments").select("client_id, amount_satang, status, provider").eq("id", id).maybeSingle();
    return data && { payer: data.client_id as string, amount: data.amount_satang as number, open: data.status === "pending", provider: data.provider as string, back: `/client/billing/pay/${id}` };
  }
  if (kind === "gym") {
    const { data } = await db.from("gym_orders").select("buyer_id, price_satang, status, provider").eq("id", id).maybeSingle();
    return data && { payer: data.buyer_id as string, amount: data.price_satang as number, open: data.status === "pending", provider: data.provider as string, back: `/pay/gym/${id}` };
  }
  if (kind === "pack") {
    const { data } = await db.from("session_packs").select("client_id, total_satang, status, provider").eq("id", id).maybeSingle();
    return data && { payer: data.client_id as string, amount: data.total_satang as number, open: data.status === "pending", provider: data.provider as string, back: `/pay/pack/${id}` };
  }
  const { data } = await db.from("ads").select("created_by, amount_satang, status, provider").eq("id", id).maybeSingle();
  return data && { payer: data.created_by as string, amount: data.amount_satang as number, open: data.status === "approved", provider: data.provider as string, back: `/pay/ad/${id}` };
}

/** The buyer says "I have transferred": the slip (in their own payment-slips folder) goes to the admin's queue */
export async function reportTransfer(formData: FormData) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const kind = String(formData.get("kind")) as TransferKind;
  const id = String(formData.get("ref_id"));
  const slip = String(formData.get("slip_path") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);
  if (!KINDS.includes(kind) || !uuid.safeParse(id).success) redirect("/");
  const db = createAdminClient();
  const order = await loadOrder(db, kind, id);
  if (!order || order.payer !== me.id || order.provider !== "transfer") redirect("/");
  const back = order.back;
  if (!order.open) redirect(`${back}?msg=closed`);
  if (!slip || !slip.startsWith(`${me.id}/`) || slip.includes("..")) redirect(`${back}?msg=noslip`);

  const { error } = await db.from("transfer_reports").upsert(
    { kind, ref_id: id, payer_id: me.id, amount_satang: order.amount, slip_path: slip, note: note || null, status: "waiting", review_note: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() },
    { onConflict: "kind,ref_id" },
  );
  if (error) {
    console.error("[transfer] report failed", error.message);
    redirect(`${back}?msg=error`);
  }
  // tell every admin there is a slip to check
  const { data: admins } = await db.from("profiles").select("id").eq("role", "admin").is("suspended_at", null);
  notify(...(admins ?? []).map((a) => ({ userId: a.id as string, kind: "billing", title: "มีสลิปโอนเงินรอตรวจ", body: `${me.full_name} แจ้งโอนแล้ว`, link: "/admin/payments", key: `transfer:${kind}:${id}` })));
  revalidatePath(back);
  redirect(`${back}?msg=sent`);
}

/** The admin found the money in the account (confirm) or did not (reject: the buyer may send a new slip) */
export async function adminReviewTransfer(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/payments");
  const reportId = String(formData.get("report_id"));
  const outcome = String(formData.get("outcome"));
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);
  if (!uuid.safeParse(reportId).success || !["confirm", "reject"].includes(outcome)) done(back, "ข้อมูลไม่ถูกต้อง", true);
  if (outcome === "reject" && !note) done(back, "ใส่เหตุผลที่ยังยืนยันไม่ได้ ลูกค้าจะเห็นข้อความนี้", true);

  const { data: r } = await db.from("transfer_reports").select("id, kind, ref_id, payer_id, amount_satang, status").eq("id", reportId).maybeSingle();
  if (!r || r.status !== "waiting") done(back, "รายการนี้ถูกจัดการไปแล้ว", true);
  const order = await loadOrder(db, r.kind as TransferKind, r.ref_id as string);
  if (!order) done(back, "ไม่พบรายการสั่งซื้อนี้แล้ว", true);

  if (outcome === "confirm") {
    if (!order.open) done(back, "รายการนี้ปิดไปแล้ว (จ่ายแล้วหรือยกเลิก)", true);
    // the same activation a gateway webhook runs: package, coach share, gym pass, pack or ad
    const result = await applyPaymentEvent({ provider: "transfer", paymentId: r.ref_id as string, status: "succeeded", amountSatang: order.amount, currency: "THB", raw: { transfer_report: r.id, confirmed_by: admin.id, at: new Date().toISOString(), note } });
    if (result !== "applied") done(back, "ยืนยันไม่สำเร็จ ตรวจยอดหรือสถานะรายการอีกครั้ง", true);
  }
  await db.from("transfer_reports").update({ status: outcome === "confirm" ? "confirmed" : "rejected", review_note: note || null, reviewed_by: admin.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", r.id).eq("status", "waiting");
  await audit(db, admin.id, outcome === "confirm" ? "transfer_confirmed" : "transfer_rejected", "payment", r.ref_id as string, { kind: r.kind, amount_satang: r.amount_satang, payer_id: r.payer_id, note });
  if (outcome === "reject") {
    notify({ userId: r.payer_id as string, kind: "billing", title: "ยังยืนยันการโอนไม่ได้", body: note, link: order.back, key: `transfer-rejected:${r.id}:${Date.now()}` });
  }
  revalidatePath("/admin", "layout");
  done(back, outcome === "confirm" ? "ยืนยันรับเงินแล้ว ระบบเปิดใช้งานให้ลูกค้าแล้ว" : "แจ้งลูกค้าให้ส่งสลิปใหม่แล้ว");
}
