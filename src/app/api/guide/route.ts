import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadGuide } from "@/lib/guide-data";

export const dynamic = "force-dynamic";

/**
 * The signed-in user's guide progress, so the tips on the page can move on right after a mission is done
 * (the page itself may not reload). { state: null } = no guide for this user right now.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ state: null }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const role = me?.role === "client" || me?.role === "trainer" ? me.role : null;
  const state = role ? await loadGuide(role) : null;
  return NextResponse.json({ state }, { headers: { "Cache-Control": "no-store" } });
}
