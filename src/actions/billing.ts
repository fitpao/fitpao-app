"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { activeProviderId, mockAllowed } from "@/lib/payments";
import { applyPaymentEvent, startCheckout, startUpgradeCheckout } from "@/lib/payments/service";
import { consentItem } from "@/lib/legal";
import { userAgent } from "@/lib/request";
import type { SupabaseClient } from "@supabase/supabase-js";

/** the refund policy shown next to the buy buttons, recorded with each checkout (best effort: never blocks paying) */
async function recordRefundPolicy(supabase: SupabaseClient) {
  const { error } = await supabase.rpc("record_consents", { p_items: consentItem("refund"), p_source: "checkout", p_user_agent: await userAgent() });
  if (error) console.error("[billing] refund policy consent not recorded:", error.message);
}

export async function choosePackage(formData: FormData) {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email as string | undefined;
  await recordRefundPolicy(supabase);

  let url: string;
  try {
    url = await startCheckout({ clientId: profile.id, email, packageId: String(formData.get("package_id")) });
  } catch (e) {
    console.error("checkout failed", e);
    redirect("/client/billing?status=error");
  }
  redirect(url);
}

/** Upgrade the running standard package to the athlete package now (price worked out on the server) */
export async function upgradeToAthlete() {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email as string | undefined;
  await recordRefundPolicy(supabase);

  let url: string;
  try {
    url = await startUpgradeCheckout({ clientId: profile.id, email });
  } catch (e) {
    console.error("upgrade checkout failed", e);
    redirect("/client/billing?status=error");
  }
  redirect(url);
}

/** ใช้ได้เฉพาะ PAYMENT_PROVIDER=mock — จำลองผลการจ่ายจาก gateway */
export async function simulatePayment(formData: FormData) {
  if (activeProviderId() !== "mock" || !mockAllowed()) throw new Error("Mock payments are disabled");
  await requireRole("client");
  const paymentId = String(formData.get("payment_id"));
  const outcome = formData.get("outcome") === "succeeded" ? "succeeded" : "failed";

  // อ่านผ่าน client ของผู้ใช้ → RLS ยืนยันว่าเป็น payment ของคนนี้จริง
  const supabase = await createClient();
  const { data: payment } = await supabase.from("payments").select("id, provider, subscription_id").eq("id", paymentId).maybeSingle();
  if (!payment || payment.provider !== "mock") redirect("/client/billing?status=error");

  await applyPaymentEvent({ provider: "mock", paymentId, status: outcome, raw: { simulated: true, at: new Date().toISOString() } });
  const { data: sub } = await supabase.from("subscriptions").select("upgrade_of").eq("id", payment!.subscription_id).maybeSingle();
  const upgraded = !!sub?.upgrade_of;
  redirect(`/client/billing?status=${outcome === "succeeded" ? (upgraded ? "upgraded" : "success") : "failed"}`);
}
