import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayISO } from "@/lib/dates";
import { defaultPricing, effectivePricing, parsePricing, type PricingCfg } from "@/lib/pricing";

/**
 * The live pricing config, read once per request. Public pages (the trainer agreement) need it too, so it is read
 * with the server key; the values are not secret (signed-in users can read the row as well).
 * If the table can't be read (migration not run yet) everything keeps working on the defaults.
 * Returns the values in force today; `upcoming` is a dated change not yet in force (to show trainers).
 */
export const getPricing = cache(async (): Promise<PricingCfg> => {
  await connection();
  try {
    const { data, error } = await createAdminClient().from("platform_pricing").select("config").eq("id", 1).maybeSingle();
    if (error) throw new Error(error.message);
    return effectivePricing(parsePricing(data?.config ?? {}), todayISO());
  } catch (e) {
    console.error("[pricing] could not read platform_pricing, using defaults:", e instanceof Error ? e.message : e);
    return defaultPricing();
  }
});
