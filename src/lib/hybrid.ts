import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";

/**
 * The Hybrid fee when a client pays a trainer (README 6.70), only while trainer_v2 is on and a fee policy is approved;
 * otherwise nothing here runs and the rank fee applies as before.
 *  - checkout: the classification and fee are quoted and bound to the order (make_quote + bind_quote)
 *  - paid: the bound quote is used once (use_quote); its fee becomes the order's fee_pct
 *    byo 0% · marketplace 10% first / 5% repeat / 10% trial · legacy: the rank fee as before (no V2 fee)
 *    review (origin unknown): money taken, the trainer's share HELD until an admin decides (resolve_review)
 */
export type Kind = "payment" | "session_pack";
export type Settled = { kind: "legacy" } | { kind: "v2"; feePct: number; held: boolean; quoteId: string };

/** at checkout; null = no V2 quote (switch off, policy not approved, or SQL not run): the old rule applies */
export async function quoteOrder(o: { kind: Kind; orderId: string; trainerId: string; clientId: string; baseSatang: number; trial?: boolean; marketplace?: boolean }): Promise<string | null> {
  if (!(await getSwitches()).trainer_v2) return null;
  const db = createAdminClient();
  // buying a trainer's pack through the app is a trusted marketplace intent, unless the pair already has an origin or a paid past
  if (o.marketplace) {
    const { data: had } = await db.from("trainer_client_origins").select("origin").eq("trainer_id", o.trainerId).eq("client_id", o.clientId).maybeSingle();
    if (!had) {
      const [pays, packs] = await Promise.all([
        db.from("payments").select("id", { count: "exact", head: true }).eq("trainer_id", o.trainerId).eq("client_id", o.clientId).in("status", ["succeeded", "refunded"]),
        db.from("session_packs").select("id", { count: "exact", head: true }).eq("trainer_id", o.trainerId).eq("client_id", o.clientId).eq("status", "paid"),
      ]);
      if (!pays.count && !packs.count) {
        const evidence = { via: "purchase", order: o.orderId, at: new Date().toISOString() };
        const { error } = await db.from("trainer_client_origins").insert({ trainer_id: o.trainerId, client_id: o.clientId, origin: "marketplace", evidence });
        if (!error) await db.from("trainer_client_origin_events").insert({ trainer_id: o.trainerId, client_id: o.clientId, kind: "purchase", origin: "marketplace", detail: evidence });
      }
    }
  }
  const { data, error } = await db.rpc("make_quote", { p_trainer: o.trainerId, p_client: o.clientId, p_order_kind: o.kind, p_base_satang: o.baseSatang, p_trial: !!o.trial });
  if (error || !data) {
    if (!/policy_not_approved/.test(error?.message ?? "")) console.error("[hybrid] quote", error?.message);
    return null;
  }
  const q = data as { id: string };
  const { error: e2 } = await db.rpc("bind_quote", { p_quote: q.id, p_order_id: o.orderId });
  if (e2) { console.error("[hybrid] bind", e2.message); return null; }
  await db.from(o.kind === "payment" ? "payments" : "session_packs").update({ quote_id: q.id }).eq("id", o.orderId);
  return q.id;
}

/** when the order is paid: the bound quote decides the fee (once; a second webhook gets the same answer) */
export async function settleOrder(orderId: string, quoteId: string | null | undefined, trainerId: string): Promise<Settled> {
  if (!quoteId) return { kind: "legacy" };
  // quoted for another coach (the client changed coach before paying): that quote doesn't apply
  const { data: bound } = await createAdminClient().from("order_quotes").select("trainer_id").eq("id", quoteId).maybeSingle();
  if (!bound || bound.trainer_id !== trainerId) return { kind: "legacy" };
  const { data, error } = await createAdminClient().rpc("use_quote", { p_quote: quoteId, p_order_id: orderId });
  if (error || !data) {
    // never guess a fee: hold the money for an admin
    console.error("[hybrid] use_quote", error?.message);
    return { kind: "v2", feePct: 10, held: true, quoteId };
  }
  const q = data as { classification: string; fee_bps: number | null };
  if (q.classification === "legacy") return { kind: "legacy" };
  if (q.classification === "review" || q.fee_bps == null) return { kind: "v2", feePct: 10, held: true, quoteId };
  return { kind: "v2", feePct: q.fee_bps / 100, held: false, quoteId };
}
