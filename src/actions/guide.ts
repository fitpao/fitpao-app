"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Hide or show the getting-started guide for the signed-in user (set_guide_hidden touches only their own row) */
async function setHidden(hidden: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase.rpc("set_guide_hidden", { p_hidden: hidden });
  if (error) console.error("[guide] set_guide_hidden failed:", error.message);
  revalidatePath("/", "layout");
}

export async function hideGuide() {
  await setHidden(true);
}

export async function showGuide() {
  await setHidden(false);
}
