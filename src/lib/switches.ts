import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSell, DEFAULT_SWITCHES, effectiveSwitches, isSwitchKey, tiersFor, type Switches } from "@/lib/features";

/**
 * The live feature switches, read once per request from feature_switches.
 * If the table can't be read (migration not run yet, network blip) the site keeps working on the defaults.
 * Locked switches (features still being moved in) and switches whose prerequisite is off read as off.
 */
export const getSwitches = cache(async (): Promise<Switches> => {
  // switch values are live data: never bake them into a page at build time (a page built with the athlete
  // switch off would stay a 404 after the admin turns it on)
  await connection();
  try {
    const { data, error } = await createAdminClient().from("feature_switches").select("key, enabled");
    if (error) throw new Error(error.message);
    const out: Switches = { ...DEFAULT_SWITCHES };
    for (const row of (data ?? []) as { key: string; enabled: boolean }[]) if (isSwitchKey(row.key)) out[row.key] = !!row.enabled;
    return effectiveSwitches(out);
  } catch (e) {
    console.error("[switches] could not read feature_switches, using defaults:", e instanceof Error ? e.message : e);
    return { ...DEFAULT_SWITCHES };
  }
});

export async function athleteEnabled() {
  return (await getSwitches()).athlete;
}

/** Package groups clients can see and buy right now */
export async function sellableTiers() {
  return tiersFor(await getSwitches());
}

/** Server-side guard for anything that would sell or start a package of this tier */
export async function canSellTier(tier: string | null | undefined) {
  return canSell(tier, await getSwitches());
}
