import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PlanVersion, Usage } from "@/lib/trainer-v2";

/** reads for the membership pages (README 6.68), as the signed-in person; null = the V2 SQL isn't run yet */
export interface SaasSub { id: string; status: string; term: "month" | "year"; current_period_start: string | null; current_period_end: string | null; cancel_at_period_end: boolean; plan: { plan_key: string } | null }
export interface SaasInvoice { id: string; term: string; amount_satang: number; status: string; period_start: string | null; period_end: string | null; paid_at: string | null; created_at: string; provider: string }

/** the newest version of each plan that isn't retired (approved first) */
export async function currentPlans(): Promise<PlanVersion[] | null> {
  const { data, error } = await (await createClient()).from("trainer_saas_plan_versions").select("*").neq("status", "retired").order("version", { ascending: false });
  if (error) return null;
  const by = new Map<string, PlanVersion>();
  for (const p of (data ?? []) as PlanVersion[]) {
    const had = by.get(p.plan_key);
    if (!had || (had.status !== "approved" && p.status === "approved")) by.set(p.plan_key, p);
  }
  const plans = (["free", "coach", "pro"] as const).map((k) => by.get(k)).filter((p): p is PlanVersion => !!p)
    .map((p) => ({ ...p, monthly_satang: Number(p.monthly_satang), annual_satang: Number(p.annual_satang), launch_annual_satang: p.launch_annual_satang == null ? null : Number(p.launch_annual_satang), launch_monthly_satang: p.launch_monthly_satang == null ? null : Number(p.launch_monthly_satang) }));
  // launch places used (README 6.71; counted with the server key: other trainers' orders aren't readable)
  const db = createAdminClient();
  await Promise.all(plans.filter((p) => p.launch_limit != null).map(async (p) => {
    const { data } = await db.rpc("saas_launch_used", { p_plan_version: p.id });
    p.launch_used = typeof data === "number" ? data : 0;
  }));
  return plans;
}

export async function myUsage(trainerId: string): Promise<Usage | null> {
  const { data, error } = await (await createClient()).rpc("trainer_usage", { p_trainer: trainerId });
  return error ? null : (data as Usage);
}

export async function mySaas(trainerId: string) {
  const supabase = await createClient();
  const [subs, invs] = await Promise.all([
    supabase.from("trainer_saas_subscriptions").select("id, status, term, current_period_start, current_period_end, cancel_at_period_end, plan:trainer_saas_plan_versions(plan_key)").eq("trainer_id", trainerId).order("created_at", { ascending: false }).limit(10),
    supabase.from("trainer_saas_invoices").select("id, term, amount_satang, status, period_start, period_end, paid_at, created_at, provider").eq("trainer_id", trainerId).order("created_at", { ascending: false }).limit(24),
  ]);
  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
  return {
    subs: ((subs.data ?? []) as unknown as (SaasSub & { plan: unknown })[]).map((s) => ({ ...s, plan: one(s.plan as { plan_key: string } | null) })),
    invoices: ((invs.data ?? []) as SaasInvoice[]).map((i) => ({ ...i, amount_satang: Number(i.amount_satang) })),
  };
}

/** has this trainer paid for a plan before? (the launch price is for a first purchase only) */
export async function paidBefore(trainerId: string) {
  const { count } = await (await createClient()).from("trainer_saas_invoices").select("id", { count: "exact", head: true }).eq("trainer_id", trainerId).in("status", ["paid", "refunded"]);
  return (count ?? 0) > 0;
}
