import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { addDays } from "@/lib/dates";
import { bangkok } from "@/lib/onsite";
import { notify } from "@/lib/notify-onsite";
import { activeProviderId, getProvider, mockAllowed } from "./index";
import type { PaymentEvent } from "./types";

/** where an ad's owner manages it (and lands after paying) */
export const adsPath = (gym: boolean) => (gym ? "/gym/promo" : "/trainer/onsite/promo");

/**
 * Pay for an ad the admin approved: the ad row is the payment (its id goes to the gateway). It runs from the day it is
 * paid for its number of days. Nothing is charged before the review, so a rejection never needs a refund.
 */
export async function startAdCheckout({ adId, payerId, email }: { adId: string; payerId: string; email?: string }) {
  const db = createAdminClient();
  const { data: ad } = await db.from("ads").select("id, gym_id, trainer_id, headline, amount_satang, days, status").eq("id", adId).maybeSingle();
  if (!ad || ad.status !== "approved") throw new Error("โฆษณานี้ยังไม่ผ่านการตรวจ หรือชำระแล้ว");
  const providerId = activeProviderId();
  if (providerId === "mock" && !mockAllowed()) throw new Error("ยังไม่ได้ตั้งค่าระบบชำระเงิน");
  await db.from("ads").update({ provider: providerId, created_by: payerId }).eq("id", ad.id);
  const back = `${siteUrl()}${adsPath(!!ad.gym_id)}`;
  const checkout = await getProvider(providerId)!.createCheckout({
    paymentId: ad.id,
    amountSatang: ad.amount_satang as number,
    description: `ฟิตเป้า โฆษณา ${ad.days} วัน: ${ad.headline}`,
    customerEmail: email,
    successUrl: `${back}?status=success`,
    cancelUrl: `${back}?status=canceled`,
    mockPath: `/pay/ad/${ad.id}`,
  });
  await db.from("ads").update({ provider_ref: checkout.providerRef }).eq("id", ad.id);
  return checkout.redirectUrl;
}

/** a gateway result for an ad (after the other kinds didn't match). Idempotent; a failure leaves it approved to retry. */
export async function applyAdEvent(event: PaymentEvent): Promise<"applied" | "ignored"> {
  const db = createAdminClient();
  let q = db.from("ads").select("id, gym_id, trainer_id, created_by, days, amount_satang, currency, provider_ref, status").eq("provider", event.provider);
  q = event.paymentId ? q.eq("id", event.paymentId) : q.eq("provider_ref", event.providerRef ?? "");
  const { data: ad } = await q.maybeSingle();
  if (!ad || ad.status !== "approved") return "ignored";
  const mismatch =
    (event.paymentId && event.providerRef && ad.provider_ref && event.providerRef !== ad.provider_ref) ||
    (event.status === "succeeded" && event.amountSatang != null && event.amountSatang !== ad.amount_satang) ||
    (event.status === "succeeded" && event.currency != null && event.currency.toUpperCase() !== String(ad.currency).toUpperCase());
  if (mismatch) {
    console.error(`[ads] ad ${ad.id} does not match the gateway event — left for review`);
    return "ignored";
  }
  if (event.status === "failed") return "applied";
  const start = bangkok(Date.now()).date;
  const { data } = await db.from("ads").update({ status: "active", paid_at: new Date().toISOString(), starts_on: start, ends_on: addDays(start, (ad.days as number) - 1), raw_event: event.raw as object, updated_at: new Date().toISOString() })
    .eq("id", ad.id).eq("status", "approved").select("id");
  if (!data?.length) return "ignored";
  if (ad.created_by) notify({ userId: ad.created_by as string, kind: "ad", title: "โฆษณาเริ่มแสดงแล้ว", body: `แสดง ${ad.days} วัน ดูยอดคนเห็นและกดได้ที่หน้าโปรโมท`, link: adsPath(!!ad.gym_id), key: `ad-live:${ad.id}` });
  return "applied";
}

/** back from the gateway before the webhook */
export async function confirmReturnedAds(payerId: string): Promise<boolean> {
  const provider = getProvider();
  if (!provider?.lookup) return false;
  const { data } = await createAdminClient().from("ads").select("id, provider_ref").eq("created_by", payerId).eq("provider", provider.id).eq("status", "approved").not("provider_ref", "is", null).limit(3);
  let waiting = false;
  for (const [i, row] of (data ?? []).entries()) {
    let settled = false;
    try {
      const event = await provider.lookup(row.provider_ref as string);
      if (event) settled = (await applyAdEvent(event)) === "applied" || event.status !== "succeeded";
    } catch (e) {
      console.error(`[ads] lookup ${provider.id} ${row.id}`, e);
    }
    if (i === 0 && !settled) waiting = true;
  }
  return waiting;
}
