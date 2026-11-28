import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { addDays, todayISO } from "@/lib/dates";
import { getPricing } from "@/lib/pricing-data";
import { getSwitches } from "@/lib/switches";
import { canBuy, newCode, validity, type GymProductKind, type TrainerPolicy } from "@/lib/gym";
import { activeProviderId, getProvider, mockAllowed } from "./index";
import type { PaymentEvent } from "./types";
import type { Profile } from "@/types/db";
import { holdCode, pickCode, priceFor, settleCode } from "@/lib/promo-data";
import type { Item } from "@/lib/promo";

/** what a gym product counts as for campaigns and partner codes (trainer passes don't take part) */
export const PROMO_ITEM: Partial<Record<GymProductKind, Item>> = { day: "day", member: "member", pt: "pt" };

export const GYMS_OFF = "ยิมพาร์ทเนอร์ยังไม่เปิดให้บริการ";
/** where a buyer lands after paying (and where pending orders are confirmed) */
export const passesPath = (role: string) => (role === "trainer" ? "/trainer/gyms" : "/client/gyms/passes");

/**
 * Buy something a partner gym sells. The order row is the payment: it goes to the gateway with its own id as the
 * reference, and applyGymOrderEvent() (from the webhook or the return page) marks it paid. Written with the server
 * key; every rule is checked here, not in the browser.
 */
export async function startGymCheckout({ buyer, email, productId }: { buyer: Profile; email?: string; productId: string }) {
  if (!(await getSwitches()).gyms) throw new Error(GYMS_OFF);
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("gym_products")
    .select("id, kind, name, price_satang, days, entries, active, gym:gyms(id, name, status, partner, paused, trainer_policy)")
    .eq("id", productId)
    .maybeSingle();
  const gym = (Array.isArray(row?.gym) ? row?.gym[0] : row?.gym) as { id: string; name: string; status: string; partner: boolean; paused: boolean; trainer_policy: TrainerPolicy } | null | undefined;
  if (!row || !row.active || !gym || gym.status !== "active" || !gym.partner || gym.paused) throw new Error("ตอนนี้ยิมนี้ไม่ได้ขายรายการนี้");
  const why = canBuy(row.kind as GymProductKind, buyer.role as "client" | "trainer" | "admin", gym.trainer_policy);
  if (why) throw new Error(why);
  const providerId = activeProviderId();
  if (providerId === "mock" && !mockAllowed()) throw new Error("ยังไม่ได้ตั้งค่าระบบชำระเงิน");

  // a campaign the gym joined, then the client's best partner code (held for this checkout)
  const item = PROMO_ITEM[row.kind as GymProductKind] ?? null;
  const priced = await priceFor({ gym: gym.id }, item, row.price_satang as number);
  const id = randomUUID();
  let off = 0, claimId: string | null = null;
  if (item && buyer.role === "client") {
    const code = await pickCode(buyer.id, item, priced.price);
    if (code && (await holdCode(code.claim.id, id))) ({ off, claimId } = { off: code.off, claimId: code.claim.id });
  }
  const pay = priced.price - off;

  let orderId: string | null = null;
  for (let i = 0; i < 4 && !orderId; i++) {
    const { data, error } = await admin
      .from("gym_orders")
      .insert({
        id, gym_id: gym.id, product_id: row.id, buyer_id: buyer.id, kind: row.kind, name: row.name, price_satang: pay,
        list_satang: priced.pct || off ? priced.list : null, discount_pct: priced.pct || null, campaign_id: priced.campaignId, subsidy_satang: priced.subsidy,
        voucher_claim_id: claimId, voucher_off_satang: off,
        days: row.days, entries_total: row.entries, provider: providerId, code: newCode(randomInt),
      })
      .select("id")
      .single();
    if (data) orderId = data.id;
    else if (!error?.message.includes("code")) break;
  }
  if (!orderId) {
    if (claimId) await settleCode(id, "gym_order", false);
    throw new Error("สร้างรายการไม่สำเร็จ ลองอีกครั้ง");
  }

  const back = `${siteUrl()}${passesPath(buyer.role)}`;
  const checkout = await getProvider(providerId)!.createCheckout({
    paymentId: orderId,
    amountSatang: pay,
    description: `ฟิตเป้า ${gym.name} ${row.name}`,
    customerEmail: email,
    successUrl: `${back}?status=success`,
    cancelUrl: `${back}?status=canceled`,
    mockPath: `/pay/gym/${orderId}`,
  });
  await admin.from("gym_orders").update({ provider_ref: checkout.providerRef }).eq("id", orderId);
  return checkout.redirectUrl;
}

/**
 * A gateway result for a gym order (called by applyPaymentEvent when the reference is not a coaching payment).
 * Idempotent: only a pending order changes, once. Paid → fee and hold from /admin/pricing (gym) are locked and the
 * dates are set (a membership queues after the buyer's running one at the same gym).
 */
export async function applyGymOrderEvent(event: PaymentEvent): Promise<"applied" | "ignored"> {
  const admin = createAdminClient();
  let q = admin.from("gym_orders").select("id, gym_id, buyer_id, kind, days, price_satang, voucher_off_satang, currency, provider_ref, status").eq("provider", event.provider);
  q = event.paymentId ? q.eq("id", event.paymentId) : q.eq("provider_ref", event.providerRef ?? "");
  const { data: order } = await q.maybeSingle();
  if (!order || order.status !== "pending") return "ignored";
  const mismatch =
    (event.paymentId && event.providerRef && order.provider_ref && event.providerRef !== order.provider_ref) ||
    (event.status === "succeeded" && event.amountSatang != null && event.amountSatang !== order.price_satang) ||
    (event.status === "succeeded" && event.currency != null && event.currency.toUpperCase() !== String(order.currency).toUpperCase());
  if (mismatch) {
    console.error(`[gym-orders] order ${order.id} does not match the gateway event (ref ${event.providerRef}, ${event.amountSatang} ${event.currency}) — left pending for review`);
    return "ignored";
  }
  if (event.status === "failed") {
    const { data } = await admin.from("gym_orders").update({ status: "failed", raw_event: event.raw as object }).eq("id", order.id).eq("status", "pending").select("id");
    if (data?.length) await settleCode(order.id, "gym_order", false);
    return data?.length ? "applied" : "ignored";
  }

  const today = todayISO();
  let running: (string | null)[] = [];
  if (order.kind === "member" || order.kind === "trainer") {
    const { data } = await admin.from("gym_orders").select("ends_on").eq("gym_id", order.gym_id).eq("buyer_id", order.buyer_id).eq("kind", order.kind).eq("status", "paid").gte("ends_on", today);
    running = (data ?? []).map((r) => r.ends_on as string | null);
  }
  const { starts_on, ends_on } = validity(order.kind as GymProductKind, order.days, today, running);
  const { gym } = await getPricing();
  const { data: claimed } = await admin
    .from("gym_orders")
    .update({ status: "paid", paid_at: new Date().toISOString(), fee_pct: gym.feePct, hold_days: gym.holdDays, starts_on, ends_on, raw_event: event.raw as object })
    .eq("id", order.id)
    .eq("status", "pending")
    .select("id");
  if (claimed?.length && order.voucher_off_satang) await settleCode(order.id, "gym_order", true, order.voucher_off_satang as number);
  // a trainer's card (README 6.39): their sessions already booked here on its days no longer carry the day pass
  if (claimed?.length && (order.kind === "member" || order.kind === "trainer")) {
    const { data: g } = await admin.from("gyms").select("trainer_policy").eq("id", order.gym_id).maybeSingle();
    if (order.kind === "trainer" || g?.trainer_policy !== "pass") {
      await admin.from("onsite_sessions").update({ trainer_entry_satang: 0 })
        .eq("trainer_id", order.buyer_id).eq("gym_id", order.gym_id).eq("status", "booked")
        .gte("starts_at", `${starts_on}T00:00:00+07:00`).lt("starts_at", `${addDays(ends_on, 1)}T00:00:00+07:00`);
    }
  }
  return claimed?.length ? "applied" : "ignored";
}

/** back from the gateway before the webhook: ask it directly about this buyer's recent pending gym orders */
export async function confirmReturnedGymOrders(buyerId: string): Promise<boolean> {
  const provider = getProvider();
  if (!provider?.lookup) return false;
  const { data } = await createAdminClient()
    .from("gym_orders")
    .select("id, provider_ref")
    .eq("buyer_id", buyerId)
    .eq("provider", provider.id)
    .eq("status", "pending")
    .not("provider_ref", "is", null)
    .gt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(3);
  let waiting = false;
  for (const [i, row] of (data ?? []).entries()) {
    let settled = false;
    try {
      const event = await provider.lookup(row.provider_ref as string);
      if (event) settled = (await applyGymOrderEvent(event)) === "applied" || event.status !== "succeeded";
    } catch (e) {
      console.error(`[gym-orders] lookup ${provider.id} ${row.id}`, e);
    }
    if (i === 0 && !settled) waiting = true;
  }
  return waiting;
}
