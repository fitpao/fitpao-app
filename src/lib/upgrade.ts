// Upgrade a running standard package to the athlete package right away, paying only the difference for the days left.
// Pure (no I/O): the checkout and the billing page both price the upgrade with these functions.
import type { Package } from "@/types/db";
import type { Membership, SubscriptionWithPackage } from "@/lib/subscription";

const DAY = 86_400_000;
/** gateways refuse tiny charges (Omise PromptPay: ฿20) */
export const UPGRADE_MIN_SATANG = 2000;
/** less than this left: renew straight into an athlete package instead */
export const UPGRADE_MIN_DAYS = 1;

/** the athlete package of the same length as the current one, else the monthly athlete package */
export function upgradeTarget(current: Package, packages: Package[]): Package | null {
  const athlete = packages.filter((p) => p.tier === "athlete" && p.is_active);
  return athlete.find((p) => p.duration_months === current.duration_months) ?? athlete.find((p) => p.duration_months === 1) ?? athlete[0] ?? null;
}

export interface UpgradeQuote {
  amountSatang: number;
  /** days of athlete access the payment buys (until the current package ends) */
  daysLeft: number;
  until: string;
  target: Package;
}

/**
 * Price = (athlete daily rate − current daily rate) × days left, rounded up to whole baht.
 * Same length packages compare over the real period of the running subscription, so a 3-month
 * upgrade bought on day one costs exactly the price difference.
 * `paidSatang` = what the client actually paid for the running package (a promotion or a later price
 * change must not move the upgrade price); without it the package's list price is used.
 */
export function quoteUpgrade(
  sub: Pick<SubscriptionWithPackage, "current_period_start" | "current_period_end" | "package">,
  target: Package,
  now = Date.now(),
  paidSatang?: number | null,
): UpgradeQuote | null {
  if (!sub.current_period_start || !sub.current_period_end || sub.package.tier === "athlete") return null;
  const start = new Date(sub.current_period_start).getTime();
  const end = new Date(sub.current_period_end).getTime();
  const left = (end - now) / DAY;
  if (left < UPGRADE_MIN_DAYS) return null;
  const periodDays = Math.max(1, (end - start) / DAY);
  const ownRate = (paidSatang && paidSatang > 0 ? paidSatang : sub.package.price_satang) / periodDays;
  const targetRate = target.duration_months === sub.package.duration_months ? target.price_satang / periodDays : target.price_satang / (target.duration_months * 30.4375);
  const raw = Math.max(0, (targetRate - ownRate) * left);
  // round to satang first (floating point), then up to whole baht
  const amountSatang = Math.max(UPGRADE_MIN_SATANG, Math.ceil(Math.round(raw) / 100) * 100);
  return { amountSatang, daysLeft: Math.ceil(left), until: sub.current_period_end, target };
}

/** The upgrade offer for this client right now, if any (paidSatang: amount paid for member.current) */
export function upgradeOffer(member: Membership, packages: Package[], now = Date.now(), paidSatang?: number | null): UpgradeQuote | null {
  const cur = member.current;
  if (!cur || cur.package.tier === "athlete" || cur.upgrade_of) return null;
  const target = upgradeTarget(cur.package, packages);
  return target ? quoteUpgrade(cur, target, now, paidSatang) : null;
}

/** What was paid for one subscription (the succeeded payment), if the rows are at hand */
export const paidFor = (payments: { subscription_id: string; status: string; amount_satang: number }[], subId: string | undefined) =>
  subId ? payments.find((p) => p.subscription_id === subId && p.status === "succeeded")?.amount_satang ?? null : null;
