"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { legalBundle } from "@/lib/legal";
import { safePath } from "@/lib/safe-path";
import { userAgent } from "@/lib/request";

export type LegalState = { error?: string } | undefined;

/** /legal/accept: accept the current terms + privacy notice (+ trainer agreement) */
export async function acceptLegal(_prev: LegalState, formData: FormData): Promise<LegalState> {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (formData.get("accept") !== "on") return { error: "ติ๊กยอมรับก่อนใช้งานต่อ" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_consents", { p_items: legalBundle(profile.role), p_source: "accept-page", p_user_agent: await userAgent() });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  redirect(safePath(formData.get("next")) ?? homePathFor(profile.role));
}
