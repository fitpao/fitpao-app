import type { SupabaseClient } from "@supabase/supabase-js";
import type { Package, Subscription } from "@/types/db";

export type SubscriptionWithPackage = Subscription & { package: Package };

/**
 * Paid packages: 'active' while the period runs and 'expired' after it ends (set by the daily job, migration 20261112).
 * Coverage is always decided by the dates, so a package that ended is never treated as running.
 */
export const PAID_STATUSES = ["active", "expired"] as const;
export const isPaidStatus = (s: string) => (PAID_STATUSES as readonly string[]).includes(s);

/** Days before the paid period ends when the client and the coach see the renewal reminder */
export const RENEW_WINDOW_DAYS = 14;

const ms = (ts: string | null) => (ts ? new Date(ts).getTime() : 0);

export interface Membership {
  /** the package covering right now (a renewal bought early is queued and starts when this ends) */
  current: SubscriptionWithPackage | null;
  /** renewal already paid, starting after `current` */
  next: SubscriptionWithPackage | null;
  /** last moment covered by everything paid so far */
  until: string | null;
  daysLeft: number;
  /** ending within RENEW_WINDOW_DAYS and nothing queued after it */
  renewDue: boolean;
  /** had a package before and nothing covers today */
  expired: boolean;
  /** the package to offer for renewal (current, or the one that just ended) */
  renewPackage: Package | null;
  nudgedAt: string | null;
}

/**
 * Online coaching starts after buying a package (migration 20261130 client_paid): paid = a package covering now or
 * bought to start later. Before that the coach sends no program or meal plan and the client sends no form check.
 */
export const paidNow = (m: Pick<Membership, "current" | "next">) => !!m.current || !!m.next;
/** never bought a package (an expired one still counts as bought: the client keeps what was sent) */
export const neverPaid = (m: Pick<Membership, "current" | "next" | "expired">) => !m.current && !m.next && !m.expired;

/** Pure: works on any list of this client's subscriptions (with package) */
export function membershipFrom(subs: SubscriptionWithPackage[], now = Date.now()): Membership {
  const paid = subs.filter((s) => isPaidStatus(s.status) && s.current_period_start && s.current_period_end);
  const current = paid.filter((s) => ms(s.current_period_start) <= now && ms(s.current_period_end) > now).sort((a, b) => ms(b.current_period_start) - ms(a.current_period_start))[0] ?? null;
  const next = paid.filter((s) => ms(s.current_period_start) > now).sort((a, b) => ms(a.current_period_start) - ms(b.current_period_start))[0] ?? null;
  const until = paid.filter((s) => ms(s.current_period_end) > now).map((s) => s.current_period_end!).sort().pop() ?? null;
  const left = until ? Math.max(0, Math.ceil((ms(until) - now) / 86_400_000)) : 0;
  // an athlete upgrade ends together with the package it upgraded: offer the upgraded (athlete) package again
  const last = paid
    .filter((s) => ms(s.current_period_end) <= now)
    .sort((a, b) => ms(b.current_period_end) - ms(a.current_period_end) || Number(!!b.upgrade_of) - Number(!!a.upgrade_of))[0] ?? null;
  return {
    current, next, until, daysLeft: left,
    renewDue: !!current && !next && left <= RENEW_WINDOW_DAYS,
    expired: !current && !next && !!last,
    renewPackage: (current ?? last)?.package ?? null,
    nudgedAt: paid.map((s) => s.renewal_nudged_at).filter(Boolean).sort().pop() ?? null,
  };
}

export async function getMembership(supabase: SupabaseClient, clientId: string): Promise<Membership> {
  const { data } = await supabase
    .from("subscriptions")
    .select("*, package:packages(*)")
    .eq("client_id", clientId)
    .in("status", PAID_STATUSES)
    .order("current_period_end", { ascending: false })
    .limit(24);
  return membershipFrom((data ?? []) as SubscriptionWithPackage[]);
}

/** the package covering today (not a renewal queued for later) */
export async function getActiveSubscription(supabase: SupabaseClient, clientId: string) {
  return (await getMembership(supabase, clientId)).current;
}

/** days until everything paid runs out */
export function daysLeft(sub: Pick<Subscription, "current_period_end"> | null): number {
  if (!sub?.current_period_end) return 0;
  return Math.max(0, Math.ceil((new Date(sub.current_period_end).getTime() - Date.now()) / 86_400_000));
}

/** Same wall-clock time n months later; Jan 31 + 1 month lands on Feb 28/29, not in March */
export function addMonthsClamped(from: Date, n: number) {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}
