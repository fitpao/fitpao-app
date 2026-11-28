import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/auth";
import { adTarget } from "@/lib/promo-data";

/** a click on an ad (signed-in clients): counted once per request, then on to the gym or the trainer */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const home = new URL("/client", request.url);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.redirect(home);
  const me = await getCurrentProfile();
  if (!me) return NextResponse.redirect(new URL(`/login?next=/client`, request.url));
  const db = createAdminClient();
  const { data: ad } = await db.from("ads").select("id, gym_id, trainer_id, status").eq("id", id).maybeSingle();
  if (!ad) return NextResponse.redirect(home);
  if (ad.status === "active" && me.role === "client") await db.rpc("ad_count", { p_ad: ad.id, p_click: true });
  return NextResponse.redirect(new URL(adTarget(ad), request.url));
}
