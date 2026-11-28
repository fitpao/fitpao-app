import "server-only";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { loadRank, RANKS } from "@/lib/rank";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { one } from "@/lib/one";
import type { Profile } from "@/types/db";
import type { TrainerCardInfo } from "@/components/tools/cards";

/** what the card makers start from: the trainer's coach page (approved words), profile and rank (read as the trainer, under RLS) */
export async function loadCardInfo(me: Profile): Promise<TrainerCardInfo> {
  const supabase = await createClient();
  const [claims, app, page, standing] = await Promise.all([
    supabase.auth.getClaims(),
    supabase.from("trainer_applications").select("certification, specialties").eq("trainer_id", me.id).maybeSingle(),
    supabase.from("coach_profiles").select("headline, specialties, certs").eq("trainer_id", me.id).maybeSingle(),
    loadRank(supabase, me.id),
  ]);
  const a = app.data as { certification: string | null; specialties: string | null } | null;
  const p = page.data as { headline: string | null; specialties: string[] | null; certs: { name: string; verified: boolean }[] | null } | null;
  const site = siteUrl().replace(/\/$/, "");
  // checked certificates first on the card
  const certs = p?.certs?.length ? [...p.certs].sort((x, y) => Number(y.verified) - Number(x.verified)).map((c) => c.name).join(", ") : a?.certification ?? "";
  return {
    name: me.full_name ?? "",
    phone: me.phone ?? "",
    email: (claims.data?.claims?.email as string | undefined) ?? "",
    certs,
    specialties: p?.specialties?.length ? p.specialties.join(", ") : a?.specialties ?? "",
    headline: p?.headline ?? "",
    rank: RANKS[standing.rank].label,
    inviteUrl: me.invite_code ? `${site}/register?code=${encodeURIComponent(me.invite_code)}` : null,
    // the QR opens the coach page; signing up from there uses the invite code
    coachUrl: `${site}/coach/${me.id}`,
  };
}

/** for the printable forms: the trainer's line on the paper, and their current clients to fill a name in */
export async function loadFormContext(me: Profile) {
  const supabase = await createClient();
  const [app, rels] = await Promise.all([
    supabase.from("trainer_applications").select("certification").eq("trainer_id", me.id).maybeSingle(),
    supabase.from("coaching_relationships").select("client:profiles!coaching_relationships_client_id_fkey(id, full_name)").eq("trainer_id", me.id).eq("status", "active"),
  ]);
  const clients = ((rels.data ?? []) as { client: { id: string; full_name: string } | { id: string; full_name: string }[] | null }[])
    .map((r) => one(r.client))
    .filter((c): c is { id: string; full_name: string } => !!c)
    .map((c) => ({ id: c.id, name: c.full_name || "ลูกค้า" }))
    .sort((x, y) => x.name.localeCompare(y.name, "th"));
  return {
    base: {
      trainer: me.full_name || "",
      cert: (app.data as { certification: string | null } | null)?.certification || "Certified Personal Trainer",
      date: formatThaiDate(todayISO(), "full"),
      phone: me.phone ?? "",
    },
    clients,
  };
}
