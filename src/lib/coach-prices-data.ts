import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Package } from "@/types/db";
import { coachPrice, packagesClientSees } from "@/lib/coach-prices";

/**
 * A coach's approved online prices on the server (README 6.31). Read with the secret key: the callers know who is
 * asking (the client buying, the coach, the admin). The prices themselves are rules in lib/coach-prices.ts.
 */
type Db = ReturnType<typeof createAdminClient>;

/** package id → the coach's approved price */
export async function coachPrices(db: Db, trainerId: string): Promise<Map<string, number>> {
  const { data } = await db.from("coach_package_prices").select("package_id, price_satang").eq("trainer_id", trainerId);
  return new Map(((data ?? []) as { package_id: string; price_satang: number }[]).map((r) => [r.package_id, r.price_satang]));
}

/** the client's online coach right now (one at a time) */
export async function clientCoachId(db: Db, clientId: string): Promise<string | null> {
  const { data } = await db.from("coaching_relationships").select("trainer_id").eq("client_id", clientId).eq("status", "active").maybeSingle();
  return (data?.trainer_id as string | undefined) ?? null;
}

/** the packages as this client pays for them: one price each, their coach's where approved (README 6.33) */
export async function packagesForClient(clientId: string, pkgs: Package[], db: Db = createAdminClient()): Promise<Package[]> {
  const coach = await clientCoachId(db, clientId);
  return packagesClientSees(pkgs, coach ? await coachPrices(db, coach) : new Map());
}

/** one package's price for this client */
export async function priceForClient(clientId: string, pkg: Package, db: Db = createAdminClient()): Promise<number> {
  const coach = await clientCoachId(db, clientId);
  return coach ? coachPrice(pkg, (await coachPrices(db, coach)).get(pkg.id)) : pkg.price_satang;
}

/** the coach's monthly online price for their page (the standard monthly package at their price), if one is on sale */
export async function coachMonthly(trainerId: string, db: Db = createAdminClient()): Promise<{ price: number; coach: boolean } | null> {
  const { data } = await db.from("packages").select("*").eq("is_active", true).eq("tier", "standard").gt("price_satang", 0).order("duration_months").order("sort_order").limit(1);
  const pkg = (data ?? [])[0] as Package | undefined;
  if (!pkg) return null;
  const price = coachPrice(pkg, (await coachPrices(db, trainerId)).get(pkg.id));
  return { price: Math.round(price / pkg.duration_months), coach: price > pkg.price_satang };
}
