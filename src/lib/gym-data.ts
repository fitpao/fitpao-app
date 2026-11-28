import { publicPic } from "@/lib/self-edit";
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import type { GymOrder, GymProduct, TrainerPolicy } from "@/lib/gym";
import type { Profile, UserRole } from "@/types/db";

export interface StaffGym {
  id: string; name: string; area: string | null; address: string | null; lat: number | null; lng: number | null; open_hours: string | null; amenities: string[];
  status: "active" | "hidden"; partner: boolean; paused: boolean; trainer_policy: TrainerPolicy; venue_fee_satang: number; role: "owner" | "staff";
  logo_path?: string | null; cover_path?: string | null; about?: string | null;
}
export interface PublicGym {
  id: string; name: string; area: string | null; address: string | null; lat: number | null; lng: number | null; open_hours: string | null; amenities: string[];
  trainer_policy: TrainerPolicy; venue_fee_satang: number;
  /** the owner's own pictures and words (README 6.43): paths in gym-photos (public) */
  logo_path?: string | null; cover_path?: string | null; about?: string | null;
}
const GYM_COLS = "id, name, area, address, lat, lng, open_hours, amenities, status, partner, paused, trainer_policy, venue_fee_satang, logo_path, cover_path, about";
/** a gym picture's public link */
export const gymPic = (p: string | null | undefined) => publicPic("gym-photos", p);
export const GYM_COOKIE = "fp_gym";

/** the gyms this account works at (read with the server key: the gym_staff table is the source of truth) */
export const myGyms = cache(async (profileId: string): Promise<StaffGym[]> => {
  const { data, error } = await createAdminClient().from("gym_staff").select(`role, gym:gyms(${GYM_COLS})`).eq("profile_id", profileId);
  if (error) return []; // migration not run yet
  return (data ?? [])
    .map((r) => {
      const g = (Array.isArray(r.gym) ? r.gym[0] : r.gym) as Omit<StaffGym, "role"> | null;
      return g ? ({ ...g, amenities: g.amenities ?? [], role: r.role as StaffGym["role"] }) : null;
    })
    .filter((g): g is StaffGym => !!g)
    .sort((a, b) => a.name.localeCompare(b.name, "th"));
});

/**
 * The /gym area: the signed-in account must work at a gym (any role; the admin adds staff on หลังบ้าน → ยิม).
 * Several gyms: the one picked last (cookie), else the first. `owner` = pages that change prices or touch money.
 */
export async function requireGymStaff(opts: { owner?: boolean } = {}): Promise<{ me: Profile; gym: StaffGym; gyms: StaffGym[] }> {
  const me = await getCurrentProfile();
  if (!me) redirect("/login?next=/gym");
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  const gyms = await myGyms(me.id);
  if (!gyms.length) redirect(homePathFor(me.role as UserRole));
  const pick = (await cookies()).get(GYM_COOKIE)?.value;
  const gym = gyms.find((g) => g.id === pick) ?? gyms[0];
  if (opts.owner && gym.role !== "owner") redirect(`/gym?error=${encodeURIComponent("หน้านี้สำหรับเจ้าของยิม")}`);
  return { me, gym, gyms };
}

/** partner gyms that sell in the app now (for clients and trainers) */
export async function partnerGyms(): Promise<(PublicGym & { from: number | null; kinds: string[] })[]> {
  const db = createAdminClient();
  const { data: gyms } = await db.from("gyms").select(GYM_COLS).eq("status", "active").eq("partner", true).eq("paused", false).order("name");
  const ids = (gyms ?? []).map((g) => g.id as string);
  const { data: products } = ids.length ? await db.from("gym_products").select("gym_id, kind, price_satang").in("gym_id", ids).eq("active", true) : { data: [] };
  return ((gyms ?? []) as (PublicGym & { amenities: string[] | null })[]).map((g) => {
    const mine = (products ?? []).filter((p) => p.gym_id === g.id);
    return { ...g, amenities: g.amenities ?? [], from: mine.length ? Math.min(...mine.map((p) => p.price_satang as number)) : null, kinds: [...new Set(mine.map((p) => p.kind as string))] };
  });
}

/** one partner gym and what it sells; null if it isn't selling */
export async function partnerGym(id: string): Promise<{ gym: PublicGym; products: GymProduct[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = createAdminClient();
  const { data: g } = await db.from("gyms").select(GYM_COLS).eq("id", id).eq("status", "active").eq("partner", true).eq("paused", false).maybeSingle();
  if (!g) return null;
  const { data: products } = await db.from("gym_products").select("id, gym_id, kind, name, note, price_satang, days, entries, active, sort").eq("gym_id", id).eq("active", true).order("sort").order("price_satang");
  return { gym: { ...(g as PublicGym), amenities: (g.amenities as string[] | null) ?? [] }, products: (products ?? []) as GymProduct[] };
}

export type MyOrder = GymOrder & { gym: { id: string; name: string; area: string | null } | null };
/** the buyer's paid gym orders, newest first */
export async function myGymOrders(buyerId: string): Promise<MyOrder[]> {
  const { data } = await createAdminClient()
    .from("gym_orders")
    .select("id, gym_id, buyer_id, kind, name, price_satang, days, entries_total, entries_used, fee_pct, hold_days, status, paid_at, starts_on, ends_on, code, created_at, gym:gyms(id, name, area)")
    .eq("buyer_id", buyerId)
    .in("status", ["paid", "refunded"])
    .order("paid_at", { ascending: false })
    .limit(50);
  return (data ?? []).map((o) => ({ ...(o as unknown as GymOrder), gym: (Array.isArray(o.gym) ? o.gym[0] : o.gym) ?? null })) as MyOrder[];
}
