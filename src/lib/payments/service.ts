import "server-only";
import { after } from "next/server";
import { sendPaymentReceipt } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { activeProviderId, getProvider, mockAllowed } from "./index";
import type { PaymentEvent } from "./types";
import type { Package, Payment } from "@/types/db";
import { addMonthsClamped, membershipFrom, PAID_STATUSES, type SubscriptionWithPackage } from "@/lib/subscription";
import { paidFor, upgradeOffer } from "@/lib/upgrade";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { loadRank } from "@/lib/rank";
import { ATHLETE_OFF_MESSAGE } from "@/lib/features";
import { athleteEnabled, canSellTier } from "@/lib/switches";
import { applyGymOrderEvent } from "./gym-orders";
import { applySessionPackEvent } from "./onsite-packs";
import { applyAdEvent } from "./ads";
import { applySaasEvent } from "./saas";
import { quoteOrder, settleOrder } from "@/lib/hybrid";
import { packagesForClient, priceForClient } from "@/lib/coach-prices-data";

/**
 * เริ่มชำระเงิน: สร้าง subscription (pending) + payment (pending) แล้วขอหน้าจ่ายจาก gateway
 * เขียนด้วย admin client เพราะผู้ใช้ไม่มีสิทธิ์สร้าง/แก้ subscription เอง (กันการปลอมสถานะ)
 */
export async function startCheckout({ clientId, email, packageId }: { clientId: string; email?: string; packageId: string }) {
  const admin = createAdminClient();
  const { data: pkg } = await admin.from("packages").select("*").eq("id", packageId).eq("is_active", true).single();
  if (!pkg) throw new Error("ไม่พบแพ็กเกจนี้");
  const p = pkg as Package;
  // athlete packages are not sold while the athlete switch is off (admin: สวิตช์ฟีเจอร์)
  if (!(await canSellTier(p.tier))) throw new Error(ATHLETE_OFF_MESSAGE);
  // the client's coach may have an approved price of their own for this package (README 6.31)
  const amount = await priceForClient(clientId, p, admin);
  const providerId = activeProviderId();
  if (providerId === "mock" && !mockAllowed()) throw new Error("ยังไม่ได้ตั้งค่าระบบชำระเงิน");

  const { data: sub, error: subErr } = await admin
    .from("subscriptions")
    .insert({ client_id: clientId, package_id: p.id, status: "pending" })
    .select("id")
    .single();
  if (subErr) throw new Error(subErr.message);

  const { data: payment, error: payErr } = await admin
    .from("payments")
    .insert({ subscription_id: sub.id, client_id: clientId, amount_satang: amount, provider: providerId })
    .select("id")
    .single();
  if (payErr) throw new Error(payErr.message);
  // สมาชิกเทรนเนอร์ V2 (README 6.70; nothing while the switch is off): quote the Hybrid fee for the client's coach now
  const { data: coachRel } = await admin.from("coaching_relationships").select("trainer_id").eq("client_id", clientId).eq("status", "active").maybeSingle();
  if (coachRel?.trainer_id) await quoteOrder({ kind: "payment", orderId: payment.id, trainerId: coachRel.trainer_id as string, clientId, baseSatang: amount }).catch((e) => console.error("[hybrid] checkout", e));

  const checkout = await getProvider(providerId)!.createCheckout({
    paymentId: payment.id,
    amountSatang: amount,
    description: `ฟิตเป้า แพ็กเกจ ${p.name}`,
    customerEmail: email,
    successUrl: `${siteUrl()}/client/billing?status=success`,
    cancelUrl: `${siteUrl()}/client/billing?status=canceled`,
  });

  await admin.from("payments").update({ provider_ref: checkout.providerRef }).eq("id", payment.id);
  return checkout.redirectUrl;
}

/**
 * อัปเกรดแพ็กทั่วไปที่ใช้อยู่เป็นแพ็กนักกีฬาทันที: ราคาคิดใหม่ที่ server ทุกครั้ง (lib/upgrade.ts)
 * สร้าง subscription แพ็กนักกีฬา (pending) ที่ชี้ไปยังแพ็กเดิม + วันสิ้นสุดเท่าแพ็กเดิม แล้วเปิดหน้าจ่าย
 */
export async function startUpgradeCheckout({ clientId, email }: { clientId: string; email?: string }) {
  if (!(await athleteEnabled())) throw new Error(ATHLETE_OFF_MESSAGE);
  const admin = createAdminClient();
  const [{ data: subs }, { data: pkgs }] = await Promise.all([
    admin.from("subscriptions").select("*, package:packages(*)").eq("client_id", clientId).in("status", PAID_STATUSES),
    admin.from("packages").select("*").eq("is_active", true),
  ]);
  const member = membershipFrom((subs ?? []) as SubscriptionWithPackage[]);
  const { data: paid } = await admin
    .from("payments")
    .select("subscription_id, status, amount_satang")
    .eq("subscription_id", member.current?.id ?? "00000000-0000-0000-0000-000000000000");
  // the athlete package at the coach's price, if they have one (README 6.31)
  const priced = await packagesForClient(clientId, (pkgs ?? []) as Package[], admin);
  const offer = upgradeOffer(member, priced, Date.now(), paidFor(paid ?? [], member.current?.id));
  if (!offer || !member.current) throw new Error("ตอนนี้อัปเกรดไม่ได้");
  const providerId = activeProviderId();
  if (providerId === "mock" && !mockAllowed()) throw new Error("ยังไม่ได้ตั้งค่าระบบชำระเงิน");

  const { data: sub, error: subErr } = await admin
    .from("subscriptions")
    .insert({ client_id: clientId, package_id: offer.target.id, status: "pending", upgrade_of: member.current.id, current_period_end: offer.until })
    .select("id")
    .single();
  if (subErr) throw new Error(subErr.message);

  const { data: payment, error: payErr } = await admin
    .from("payments")
    .insert({ subscription_id: sub.id, client_id: clientId, amount_satang: offer.amountSatang, provider: providerId })
    .select("id")
    .single();
  if (payErr) throw new Error(payErr.message);
  // สมาชิกเทรนเนอร์ V2 (README 6.70; nothing while the switch is off): quote the Hybrid fee for the client's coach now
  const { data: coachRel } = await admin.from("coaching_relationships").select("trainer_id").eq("client_id", clientId).eq("status", "active").maybeSingle();
  if (coachRel?.trainer_id) await quoteOrder({ kind: "payment", orderId: payment.id, trainerId: coachRel.trainer_id as string, clientId, baseSatang: offer.amountSatang }).catch((e) => console.error("[hybrid] checkout", e));

  const checkout = await getProvider(providerId)!.createCheckout({
    paymentId: payment.id,
    amountSatang: offer.amountSatang,
    description: `ฟิตเป้า อัปเกรดเป็น${offer.target.name} ถึง ${formatThaiDate(toLocalISODate(offer.until), "short")}`,
    customerEmail: email,
    successUrl: `${siteUrl()}/client/billing?status=upgraded`,
    cancelUrl: `${siteUrl()}/client/billing?status=canceled`,
  });

  await admin.from("payments").update({ provider_ref: checkout.providerRef }).eq("id", payment.id);
  return checkout.redirectUrl;
}

/**
 * ลูกค้ากลับมาจากหน้าจ่ายเงินแล้ว แต่ webhook อาจยังมาไม่ถึง: ถาม gateway ตรง ๆ (เฉพาะ gateway ที่มี lookup)
 * สำหรับรายการ pending ของลูกค้าคนนี้ใน 2 วันล่าสุด แล้วส่งผลเข้า applyPaymentEvent() ตัวเดียวกับ webhook
 * คืนค่า true ถ้ายังมีรายการที่รอยืนยันอยู่ (หน้าเว็บจะรีเฟรชเองอีกครั้ง)
 */
export async function confirmReturnedPayments(clientId: string): Promise<boolean> {
  const provider = getProvider();
  if (!provider?.lookup) return false;
  const admin = createAdminClient();
  const { data } = await admin
    .from("payments")
    .select("id, provider_ref")
    .eq("client_id", clientId)
    .eq("provider", provider.id)
    .eq("status", "pending")
    .not("provider_ref", "is", null)
    .gt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(3);
  // older unpaid checkouts are only checked in case they were paid; the newest one is the one the client just finished
  let waiting = false;
  for (const [i, row] of (data ?? []).entries()) {
    let settled = false;
    try {
      const event = await provider.lookup(row.provider_ref as string);
      if (event) settled = (await applyPaymentEvent(event)) === "applied" || event.status !== "succeeded";
    } catch (e) {
      console.error(`[billing] lookup ${provider.id} ${row.id}`, e);
    }
    if (i === 0 && !settled) waiting = true;
  }
  return waiting;
}

/**
 * รับผลการชำระเงิน (จาก webhook หรือ mock) — idempotent: เรียกซ้ำกี่ครั้งก็ได้ผลเท่าเดิม
 * จ่ายสำเร็จ → เปิด subscription ต่อจากวันหมดอายุเดิม (ถ้ายังไม่หมด) เพื่อไม่ให้วันที่ซื้อทับกัน
 */
export async function applyPaymentEvent(event: PaymentEvent): Promise<"applied" | "ignored"> {
  const admin = createAdminClient();
  let query = admin.from("payments").select("*").eq("provider", event.provider);
  query = event.paymentId ? query.eq("id", event.paymentId) : query.eq("provider_ref", event.providerRef ?? "");
  const { data } = await query.maybeSingle();
  const payment = data as Payment | null;
  // not a coaching payment: it may be a gym partner order, an onsite session pack, an ad or a trainer's plan (same gateway, their own tables)
  if (!payment) {
    for (const apply of [applyGymOrderEvent, applySessionPackEvent, applyAdEvent, applySaasEvent]) if ((await apply(event)) === "applied") return "applied";
    return "ignored";
  }
  if (payment.status !== "pending") return "ignored";

  // the gateway must report the same charge we created: same reference, amount and currency
  const mismatch =
    (event.paymentId && event.providerRef && payment.provider_ref && event.providerRef !== payment.provider_ref) ||
    (event.status === "succeeded" && event.amountSatang != null && event.amountSatang !== payment.amount_satang) ||
    (event.status === "succeeded" && event.currency != null && event.currency.toUpperCase() !== payment.currency.toUpperCase());
  if (mismatch) {
    console.error(`[billing] payment ${payment.id} does not match the gateway event (ref ${event.providerRef}, ${event.amountSatang} ${event.currency}) — left pending for review`);
    return "ignored";
  }

  // ส่วนแบ่งเทรนเนอร์: ระดับโค้ช (หรือเงื่อนไขพิเศษที่ผู้ดูแลตั้ง) ณ ตอนที่ลูกค้าจ่าย กำหนดค่าธรรมเนียมและวันรอเคลียร์ของรายการนี้ (ไม่ย้อนเปลี่ยนภายหลัง)
  // only a coach who is approved and not suspended earns a share; otherwise the platform holds it
  let share: { trainer_id: string; fee_pct: number; hold_days: number; held_for_review?: boolean } | null = null;
  if (event.status === "succeeded") {
    const { data: rel } = await admin
      .from("coaching_relationships")
      .select("trainer_id, trainer:profiles!coaching_relationships_trainer_id_fkey(suspended_at, approved_at)")
      .eq("client_id", payment.client_id)
      .eq("status", "active")
      .maybeSingle();
    const coach = (Array.isArray(rel?.trainer) ? rel?.trainer[0] : rel?.trainer) as { suspended_at: string | null; approved_at: string | null } | null | undefined;
    if (rel?.trainer_id && coach && !coach.suspended_at && coach.approved_at) {
      const { feePct, holdDays } = await loadRank(admin, rel.trainer_id);
      // the Hybrid quote bound at checkout decides the fee (README 6.70); legacy and no quote: the rank fee as before
      const v2 = await settleOrder(payment.id, (payment as Payment & { quote_id?: string | null }).quote_id, rel.trainer_id);
      share = v2.kind === "v2"
        ? { trainer_id: rel.trainer_id, fee_pct: v2.feePct, hold_days: holdDays, held_for_review: v2.held }
        : { trainer_id: rel.trainer_id, fee_pct: feePct, hold_days: holdDays };
    }
  }

  // อัปเดตแบบมีเงื่อนไข status = pending → กัน webhook ซ้ำซ้อนพร้อมกัน
  const { data: claimed } = await admin
    .from("payments")
    .update({
      status: event.status,
      paid_at: event.status === "succeeded" ? new Date().toISOString() : null,
      raw_event: event.raw as object,
      ...(share ?? {}),
    })
    .eq("id", payment.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return "ignored";

  if (event.status === "failed") {
    await admin.from("subscriptions").update({ status: "canceled", canceled_at: new Date().toISOString() }).eq("id", payment.subscription_id);
    return "applied";
  }

  const { data: sub } = await admin.from("subscriptions").select("*, package:packages(duration_months)").eq("id", payment.subscription_id).single();
  const months = (sub?.package as { duration_months: number } | null)?.duration_months ?? 1;

  // athlete upgrade: starts now and ends with the package it upgrades (it is not a renewal, nothing is queued)
  if (sub?.upgrade_of) {
    const now = Date.now();
    // the package being upgraded was canceled or refunded while the client was paying: nothing to upgrade
    const { data: baseSub } = await admin.from("subscriptions").select("status").eq("id", sub.upgrade_of).maybeSingle();
    if (baseSub?.status !== "active") {
      await admin.from("subscriptions").update({ status: "canceled", canceled_at: new Date(now).toISOString() }).eq("id", payment.subscription_id);
      console.error(`[billing] athlete upgrade paid after its package ended — refund payment ${payment.id} (${payment.amount_satang} satang)`);
      return "applied";
    }
    const planned = sub.current_period_end ? new Date(sub.current_period_end).getTime() : 0;
    // a webhook that arrives after the old package ended still gives at least one day
    const end = new Date(Math.max(planned, now + 86_400_000));
    const { error } = await admin
      .from("subscriptions")
      .update({ status: "active", current_period_start: new Date(now).toISOString(), current_period_end: end.toISOString() })
      .eq("id", payment.subscription_id);
    if (error) {
      // the same package was already upgraded (e.g. two checkouts opened in two tabs, both paid):
      // the database allows one active upgrade per package, so this payment needs a refund by hand
      await admin.from("subscriptions").update({ status: "canceled", canceled_at: new Date(now).toISOString() }).eq("id", payment.subscription_id);
      console.error(`[billing] duplicate athlete upgrade paid — refund payment ${payment.id} (${payment.amount_satang} satang): ${error.message}`);
    } else receiptLater(payment.id);
    return "applied";
  }

  const { data: current } = await admin
    .from("subscriptions")
    .select("current_period_end")
    .eq("client_id", payment.client_id)
    .eq("status", "active")
    .gt("current_period_end", new Date().toISOString())
    .order("current_period_end", { ascending: false })
    .limit(1)
    .maybeSingle();

  const start = current?.current_period_end ? new Date(current.current_period_end) : new Date();
  const end = addMonthsClamped(start, months); // 31 ม.ค. + 1 เดือน = สิ้นเดือน ก.พ. (ไม่เลยไปมีนาคม)

  await admin
    .from("subscriptions")
    .update({ status: "active", current_period_start: start.toISOString(), current_period_end: end.toISOString() })
    .eq("id", payment.subscription_id);

  receiptLater(payment.id);
  return "applied";
}

/** the "payment succeeded" email with the receipt, sent after the response so the webhook answers quickly */
function receiptLater(paymentId: string) {
  const run = () => sendPaymentReceipt(paymentId).catch((e) => console.error("[billing] receipt email failed", e));
  try {
    after(run);
  } catch {
    void run(); // outside a request (scripts): send now
  }
}
