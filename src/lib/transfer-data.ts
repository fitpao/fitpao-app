import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPaymentEvent } from "@/lib/payments/service";
import { passesPath } from "@/lib/payments/gym-orders";
import { adsPath } from "@/lib/payments/ads";
import { packLabel } from "@/lib/onsite";
import { isThaiQr, transferCode, type TransferAccount, type TransferKind } from "@/lib/transfer";

/**
 * The server side of paying by transfer (README 6.63): the account, a purchase waiting for its money (in any of the
 * four tables that are paid for), its slips, and the admin's approval — which goes through applyPaymentEvent(), the
 * same path a gateway's webhook takes, so packages, passes, packs and ads start exactly as before.
 */

type Db = ReturnType<typeof createAdminClient>;
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null));

/** the account people pay to (null before 20261218000000_bank_transfer.sql is run) */
export async function getTransferAccount(db: Db = createAdminClient()): Promise<TransferAccount | null> {
  const { data, error } = await db.from("transfer_account").select("bank, account_no, account_name, qr_path, qr_payload").eq("id", 1).maybeSingle();
  if (error || !data) return null;
  return {
    bank: data.bank as string,
    accountNo: data.account_no as string,
    accountName: data.account_name as string,
    qrPath: (data.qr_path as string | null) ?? null,
    qrPayload: isThaiQr(data.qr_payload as string | null) ? (data.qr_payload as string) : null,
  };
}

/** the QR picture's address: a file of the app as it is, otherwise the public pay-info bucket */
export function qrPictureUrl(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("/")) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  return base ? `${base}/storage/v1/object/public/pay-info/${path.split("/").map(encodeURIComponent).join("/")}` : null;
}

export interface TransferTarget {
  kind: TransferKind;
  id: string;
  code: string;
  ownerId: string;
  amountSatang: number;
  title: string;
  /** pending: waiting for the money · paid · closed: canceled or failed */
  state: "pending" | "paid" | "closed";
  /** where the buyer manages what they bought */
  back: string;
  createdAt: string;
}

/** one purchase paid by transfer, from whichever table has it (null: none, or not paid by transfer) */
export async function findTransferTarget(id: string, db: Db = createAdminClient()): Promise<TransferTarget | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [pay, order, pack, ad, saas] = await Promise.all([
    db.from("payments").select("id, client_id, amount_satang, status, created_at, subscription:subscriptions(upgrade_of, package:packages(name))").eq("id", id).eq("provider", "transfer").maybeSingle(),
    db.from("gym_orders").select("id, buyer_id, price_satang, status, name, created_at, gym:gyms(name), buyer:profiles!gym_orders_buyer_id_fkey(role)").eq("id", id).eq("provider", "transfer").maybeSingle(),
    db.from("session_packs").select("id, client_id, total_satang, status, kind, sessions, created_at, trainer:profiles!session_packs_trainer_id_fkey(full_name)").eq("id", id).eq("provider", "transfer").maybeSingle(),
    db.from("ads").select("id, created_by, amount_satang, status, days, headline, gym_id, provider_ref, paid_at, created_at").eq("id", id).eq("provider", "transfer").maybeSingle(),
    // a trainer's plan (README 6.68; an error before that SQL is run reads as none)
    db.from("trainer_saas_invoices").select("id, trainer_id, amount_satang, status, term, created_at, plan:trainer_saas_plan_versions(plan_key)").eq("id", id).eq("provider", "transfer").maybeSingle(),
  ]);
  const base = { id, code: transferCode(id) };
  if (pay.data) {
    const p = pay.data;
    const sub = one(p.subscription as unknown as { upgrade_of: string | null; package: { name: string } | { name: string }[] | null } | null);
    const name = one(sub?.package ?? null)?.name ?? "";
    return {
      ...base, kind: "payment", ownerId: p.client_id as string, amountSatang: p.amount_satang as number, createdAt: p.created_at as string,
      title: sub?.upgrade_of ? `อัปเกรดเป็น${name || "แพ็กนักกีฬา"}` : `แพ็กเกจ ${name}`.trim(),
      state: p.status === "pending" ? "pending" : p.status === "succeeded" || p.status === "refunded" ? "paid" : "closed",
      back: "/client/billing",
    };
  }
  if (order.data) {
    const o = order.data;
    return {
      ...base, kind: "gym_order", ownerId: o.buyer_id as string, amountSatang: o.price_satang as number, createdAt: o.created_at as string,
      title: `${one(o.gym as unknown as { name: string } | null)?.name ?? "ยิม"} · ${o.name}`,
      state: o.status === "pending" ? "pending" : o.status === "paid" || o.status === "refunded" ? "paid" : "closed",
      back: passesPath(one(o.buyer as unknown as { role: string } | null)?.role ?? "client"),
    };
  }
  if (pack.data) {
    const k = pack.data;
    return {
      ...base, kind: "session_pack", ownerId: k.client_id as string, amountSatang: k.total_satang as number, createdAt: k.created_at as string,
      title: `เทรนกับ ${one(k.trainer as unknown as { full_name: string } | null)?.full_name ?? "เทรนเนอร์"} · ${packLabel({ kind: k.kind as string, sessions: k.sessions as number })}`,
      state: k.status === "pending" ? "pending" : k.status === "failed" || k.status === "canceled" ? "closed" : "paid",
      back: "/client/onsite",
    };
  }
  if (ad.data && ad.data.created_by) {
    const a = ad.data;
    // an approved ad waits for its money once its owner chose to pay (it has a reference); paid once it has a paid date
    const waiting = a.status === "approved" && !a.paid_at && !!a.provider_ref;
    return {
      ...base, kind: "ad", ownerId: a.created_by as string, amountSatang: a.amount_satang as number, createdAt: a.created_at as string,
      title: `โฆษณา ${a.days} วัน: ${a.headline}`,
      state: waiting ? "pending" : a.paid_at ? "paid" : "closed",
      back: adsPath(!!a.gym_id),
    };
  }
  if (saas.data) {
    const v = saas.data;
    const plan = one(v.plan as unknown as { plan_key: string } | null)?.plan_key ?? "";
    return {
      ...base, kind: "saas", ownerId: v.trainer_id as string, amountSatang: Number(v.amount_satang), createdAt: v.created_at as string,
      title: `สมาชิกเทรนเนอร์ ${plan.toUpperCase()} ${v.term === "year" ? "1 ปี" : "1 เดือน"}`,
      state: v.status === "pending" ? "pending" : v.status === "paid" || v.status === "refunded" ? "paid" : "closed",
      back: "/trainer/membership",
    };
  }
  return null;
}

export interface SlipRow {
  id: string;
  kind: TransferKind;
  target_id: string;
  payer_id: string;
  amount_satang: number;
  slip_path: string;
  slip_sha256: string | null;
  transferred_at: string | null;
  note: string | null;
  status: "submitted" | "approved" | "rejected" | "replaced" | "canceled";
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
}
export const SLIP_COLUMNS = "id, kind, target_id, payer_id, amount_satang, slip_path, slip_sha256, transferred_at, note, status, reject_reason, reviewed_at, created_at";

/** the purchases this person still has to pay by transfer, newest first, with the state of their last slip */
export async function myWaitingTransfers(userId: string, db: Db = createAdminClient()) {
  const [pays, orders, packs, ads, saas] = await Promise.all([
    db.from("payments").select("id").eq("client_id", userId).eq("provider", "transfer").eq("status", "pending").limit(5),
    db.from("gym_orders").select("id").eq("buyer_id", userId).eq("provider", "transfer").eq("status", "pending").limit(5),
    db.from("session_packs").select("id").eq("client_id", userId).eq("provider", "transfer").eq("status", "pending").limit(5),
    db.from("ads").select("id").eq("created_by", userId).eq("provider", "transfer").eq("status", "approved").not("provider_ref", "is", null).limit(5),
    db.from("trainer_saas_invoices").select("id").eq("trainer_id", userId).eq("provider", "transfer").eq("status", "pending").limit(5),
  ]);
  const ids = [...(pays.data ?? []), ...(orders.data ?? []), ...(packs.data ?? []), ...(ads.data ?? []), ...(saas.data ?? [])].map((r) => r.id as string);
  if (!ids.length) return [];
  const [targets, slips] = await Promise.all([
    Promise.all(ids.map((id) => findTransferTarget(id, db))),
    db.from("transfer_slips").select("target_id, status, created_at").in("target_id", ids).order("created_at", { ascending: false }),
  ]);
  return targets
    .filter((t): t is TransferTarget => !!t && t.state === "pending" && t.ownerId === userId)
    .map((t) => ({ ...t, slip: ((slips.data ?? []).find((s) => s.target_id === t.id)?.status as SlipRow["status"] | undefined) ?? null }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The admin approves a slip: the purchase becomes paid through the gateway path (idempotent there), then the slip is
 * marked. Two admins pressing at once: only one purchase change happens; the other is told it is already paid.
 */
export async function approveSlip(slipId: string, adminId: string, db: Db = createAdminClient()): Promise<{ ok: true; target: TransferTarget } | { ok: false; error: string }> {
  const { data: slip } = await db.from("transfer_slips").select(SLIP_COLUMNS).eq("id", slipId).maybeSingle();
  const s = slip as SlipRow | null;
  if (!s || s.status !== "submitted") return { ok: false, error: "สลิปนี้ตรวจไปแล้ว" };
  const target = await findTransferTarget(s.target_id, db);
  if (!target) return { ok: false, error: "ไม่พบรายการที่สลิปนี้จ่าย" };
  if (target.state !== "pending") {
    await db.from("transfer_slips").update({ status: "canceled", reviewed_by: adminId, reviewed_at: new Date().toISOString(), reject_reason: "รายการนี้ไม่รอชำระแล้ว" }).eq("id", s.id).eq("status", "submitted");
    return { ok: false, error: target.state === "paid" ? "รายการนี้ชำระแล้ว" : "รายการนี้ถูกยกเลิกแล้ว" };
  }
  const applied = await applyPaymentEvent({
    provider: "transfer",
    paymentId: target.id,
    providerRef: `transfer_${target.id}`,
    status: "succeeded",
    amountSatang: target.amountSatang,
    currency: "THB",
    raw: { transfer_slip: s.id, approved_by: adminId, at: new Date().toISOString() },
  });
  if (applied !== "applied") {
    const now = await findTransferTarget(s.target_id, db);
    return { ok: false, error: now?.state === "paid" ? "รายการนี้ชำระแล้ว" : "เปิดใช้รายการนี้ไม่ได้ (ดูบันทึกของระบบ)" };
  }
  await db.from("transfer_slips").update({ status: "approved", reviewed_by: adminId, reviewed_at: new Date().toISOString() }).eq("id", s.id).eq("status", "submitted");
  return { ok: true, target };
}
