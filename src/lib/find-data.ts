import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { mayOwnPrice, monthlyPrice, sessionPrice } from "@/lib/pricing";
import { planPricesOf } from "@/lib/onsite-data";
import { effectivePlans } from "@/lib/price-sheet";
import { loadRank, type Rank } from "@/lib/rank";
import { metres, type LatLng } from "@/lib/geo";
import { freeStarts, type Slot } from "@/lib/onsite";
import type { GymProduct } from "@/lib/gym";
import { busyStarts, type GymBrief } from "@/lib/onsite-data";
import { reviewStatsFor } from "@/lib/review-data";
import { REVIEW_MIN_AVG, type ReviewStats } from "@/lib/reviews";

/**
 * หาเทรนเนอร์: who a client can find and buy from without a link — listed, identity verified, approved, not
 * suspended, with hours somewhere. Read with the server key (clients can't read other trainers' rows).
 */
export interface FoundTrainer {
  id: string; name: string; headline: string | null; about: string | null; specialties: string[]; rank: Rank;
  price: { rate: number; trial: number; source: "admin" | "own" | "standard" };
  /** เหมารายเดือน (README 6.34): the price a month, null when the admin turned monthly plans off */
  monthly: { perMonth: number; source: "admin" | "own" | "standard" } | null;
  /** the trainer's own price for a pack ("p10", "m3" → satang; README 6.37), what clients pay instead of the derived one */
  plans: Record<string, number>;
  /** `members`: a partner gym's member products, for a monthly plan's membership (README 6.39; memberFor in lib/gym) */
  gyms: (GymBrief & { lat: number | null; lng: number | null; away: number | null; members: Pick<GymProduct, "id" | "kind" | "name" | "price_satang" | "days" | "active">[] })[];
  mobile: { area: string | null; radiusKm: number; fee: number; reaches: boolean | null } | null;
  slots: Slot[]; next: number | null; away: number | null;
  /** stars from clients who trained with them (hidden reviews don't count) */
  reviews: ReviewStats;
}
export interface FindQuery { gym?: string; specialty?: string; where?: "gym" | "mobile"; maxRate?: number; near?: LatLng | null }

export async function findTrainers(q: FindQuery, only?: string): Promise<FoundTrainer[]> {
  const db = createAdminClient();
  let pq = db.from("onsite_profiles").select("trainer_id, headline, about, specialties, own_rate, own_trial, admin_rate, admin_trial, mobile_on, mobile_area, mobile_lat, mobile_lng, mobile_radius_km, mobile_fee_satang, trainer:profiles!onsite_profiles_trainer_id_fkey(id, full_name, approved_at, suspended_at, erased_at)").eq("listed", true).eq("id_status", "verified").limit(100);
  if (only) pq = pq.eq("trainer_id", only);
  const [{ data: profiles }, { data: gyms }, cfg] = await Promise.all([pq, db.from("gyms").select("id, name, area, partner, paused, trainer_policy, venue_fee_satang, open_hours, lat, lng").eq("status", "active"), getPricing()]);
  const live = (profiles ?? []).filter((p) => {
    const t = (Array.isArray(p.trainer) ? p.trainer[0] : p.trainer) as { approved_at: string | null; suspended_at: string | null; erased_at: string | null } | null;
    return t?.approved_at && !t.suspended_at && !t.erased_at;
  });
  if (!live.length) return [];
  const ids = live.map((p) => p.trainer_id as string);
  // monthly prices (read apart, so the page still works before that SQL is run) and the gyms' memberships
  const [{ data: slotRows }, monthRes, { data: memberRows }] = await Promise.all([
    db.from("trainer_slots").select("trainer_id, gym_id, dow, start_min, end_min").in("trainer_id", ids),
    db.from("onsite_profiles").select("trainer_id, own_monthly, admin_monthly").in("trainer_id", ids),
    db.from("gym_products").select("id, gym_id, kind, name, price_satang, days, active").eq("kind", "member").eq("active", true),
  ]);
  const monthlyReady = cfg.monthly.on && !monthRes.error;
  const packPrices = await planPricesOf(ids);
  const monthOf = new Map(((monthRes.data ?? []) as { trainer_id: string; own_monthly: number | null; admin_monthly: number | null }[]).map((r) => [r.trainer_id, r]));
  const membersOf = (gymId: string) => ((memberRows ?? []) as (Pick<GymProduct, "id" | "kind" | "name" | "price_satang" | "days" | "active"> & { gym_id: string })[]).filter((x) => x.gym_id === gymId);
  const now = Date.now();
  const out: FoundTrainer[] = [];
  for (const p of live) {
    const slots = (slotRows ?? []).filter((s) => s.trainer_id === p.trainer_id) as (Slot & { trainer_id: string })[];
    if (!slots.length) continue;
    const t = (Array.isArray(p.trainer) ? p.trainer[0] : p.trainer) as { id: string; full_name: string };
    const mine = (gyms ?? [])
      .filter((g) => slots.some((s) => s.gym_id === g.id) && !(g.partner && g.trainer_policy === "closed"))
      .map((g) => ({
        ...(g as GymBrief & { lat: number | null; lng: number | null }),
        away: q.near && g.lat != null && g.lng != null ? metres(q.near, { lat: g.lat, lng: g.lng }) : null,
        members: membersOf(g.id as string),
      }));
    const mobile = p.mobile_on && p.mobile_lat != null && p.mobile_lng != null && p.mobile_radius_km != null && slots.some((s) => s.gym_id === null)
      ? { area: p.mobile_area as string | null, radiusKm: p.mobile_radius_km as number, fee: (p.mobile_fee_satang as number | null) ?? 0, reaches: q.near ? metres(q.near, { lat: p.mobile_lat as number, lng: p.mobile_lng as number }) <= (p.mobile_radius_km as number) * 1000 : null }
      : null;
    // filters
    if (q.gym && !mine.some((g) => g.id === q.gym)) continue;
    if (q.where === "mobile" && (!mobile || mobile.reaches === false)) continue;
    if (q.where === "gym" && !mine.length) continue;
    if (!mine.length && !mobile) continue;
    const specs = (p.specialties as string[] | null) ?? [];
    if (q.specialty && !specs.some((s) => s.includes(q.specialty!)) && !(p.headline ?? "").includes(q.specialty)) continue;
    const standing = await loadRank(db, t.id, "onsite");
    const own = p.own_rate != null ? { rate: p.own_rate as number, trial: p.own_trial as number } : null;
    const special = p.admin_rate != null ? { rate: p.admin_rate as number, trial: p.admin_trial as number } : null;
    const price = sessionPrice(cfg, standing.rank, own, special);
    if (q.maxRate && price.rate > q.maxRate) continue;
    const mrow = monthOf.get(t.id);
    const monthly = monthlyReady ? monthlyPrice(cfg, standing.rank, mrow?.own_monthly ?? null, mrow?.admin_monthly ?? null) : null;
    const busy = await busyStarts({ trainer: t.id });
    const places = [...mine.map((g) => g.id as string | null), ...(mobile ? [null] : [])];
    const next = places.map((g) => freeStarts(slots, g, busy, now, 7, now)[0]).filter((x): x is number => !!x).sort((a, b) => a - b)[0] ?? null;
    const aways = [...mine.map((g) => g.away), mobile?.reaches ? 0 : null].filter((x): x is number => x != null);
    out.push({
      id: t.id, name: t.full_name || "เทรนเนอร์", headline: p.headline as string | null, about: p.about as string | null, specialties: specs, rank: standing.rank,
      price: { rate: price.rate, trial: price.trial, source: price.source }, monthly, gyms: mine,
      plans: Object.fromEntries(effectivePlans(packPrices.get(t.id) ?? new Map(), mayOwnPrice(cfg, standing.rank))), mobile, slots, next, away: aways.length ? Math.min(...aways) : null,
      reviews: { avg: 0, count: 0, dist: [0, 0, 0, 0, 0] },
    });
  }
  const stats = await reviewStatsFor(out.map((t) => t.id));
  out.forEach((t) => (t.reviews = stats.get(t.id) ?? t.reviews));
  const order: Rank[] = ["platinum", "gold", "silver", "bronze"];
  // an average counts for the order only once enough people reviewed (one 5★ shouldn't jump the queue)
  const stars = (t: FoundTrainer) => (t.reviews.count >= REVIEW_MIN_AVG ? t.reviews.avg : 0);
  return out.sort((a, b) =>
    q.near && a.away != null && b.away != null ? a.away - b.away
      : q.near && (a.away != null) !== (b.away != null) ? (a.away != null ? -1 : 1)
        : order.indexOf(a.rank) - order.indexOf(b.rank) || stars(b) - stars(a) || (a.next ?? Infinity) - (b.next ?? Infinity));
}
