import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSwitches } from "@/lib/switches";
import { guideSwitch, parseGuideState, type GuideRole, type GuideState } from "@/lib/guide";

/**
 * The signed-in user's guide, or null while the admin has its switch off (or the guides migration hasn't run).
 * Read once per request (the layout and the home page share it) with the user's own session:
 * guide_state() only ever reads the caller's data.
 */
export const loadGuide = cache(async (role: GuideRole): Promise<GuideState | null> => {
  const switches = await getSwitches();
  if (!switches[guideSwitch(role)]) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("guide_state");
  if (error) {
    console.error("[guide] guide_state failed:", error.message);
    return null;
  }
  const s = parseGuideState(data);
  return s && s.role === role ? s : null;
});
