import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify-onsite";
import type { PaymentEvent } from "./types";

/**
 * A payment result for a trainer's own plan (README 6.68: trainer_saas_invoices). Called by applyPaymentEvent after
 * the other tables. The plan turns on in the database in one step (activate_saas_invoice: idempotent, dates from the
 * end of a running period when renewing early). SaaS money is the platform's: it never enters the trainer's wallet.
 */
export async function applySaasEvent(event: PaymentEvent): Promise<"applied" | "ignored"> {
  if (!event.paymentId) return "ignored";
  const db = createAdminClient();
  const { data: inv, error } = await db.from("trainer_saas_invoices").select("id, trainer_id, subscription_id, amount_satang, status, provider, provider_ref, term").eq("id", event.paymentId).eq("provider", event.provider).maybeSingle();
  if (error || !inv || inv.status !== "pending") return "ignored";
  if (event.status === "succeeded" && event.amountSatang != null && event.amountSatang !== inv.amount_satang) {
    console.error(`[saas] invoice ${inv.id} does not match the payment (${event.amountSatang}) — left for review`);
    return "ignored";
  }
  if (event.status === "failed") {
    const { data } = await db.from("trainer_saas_invoices").update({ status: "canceled" }).eq("id", inv.id).eq("status", "pending").select("id");
    await db.from("trainer_saas_subscriptions").update({ status: "canceled" }).eq("id", inv.subscription_id).eq("status", "pending");
    return data?.length ? "applied" : "ignored";
  }
  const { error: e2 } = await db.rpc("activate_saas_invoice", { p_invoice: inv.id });
  if (e2) {
    console.error(`[saas] activate ${inv.id}`, e2.message);
    return "ignored";
  }
  await db.from("trainer_saas_invoices").update({ provider_ref: event.providerRef ?? null }).eq("id", inv.id).is("provider_ref", null);
  notify({ userId: inv.trainer_id as string, kind: "saas", title: "แพ็กสมาชิกเทรนเนอร์เริ่มแล้ว", body: inv.term === "year" ? "ใช้ได้ 1 ปี" : "ใช้ได้ 1 เดือน", link: "/trainer/membership", key: `saas:${inv.id}` });
  return "applied";
}
