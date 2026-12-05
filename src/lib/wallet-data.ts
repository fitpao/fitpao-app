import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/one";
import { entryCost, onlineIncome, packIncome, type IncomeRow } from "@/lib/wallet";
import type { EarningRow } from "@/types/db";

/**
 * Everything that came into one trainer's wallet, newest first (README 6.32): online payments (my_earnings, as the
 * trainer) and paid ที่ยิม packs (read with the server key for this trainer only; the fee stays out of clients' reach).
 */
export async function trainerIncome(trainerId: string, d: { feePct: number; holdDays: number }, limit = 200): Promise<IncomeRow[]> {
  const supabase = await createClient();
  const [online, packs, entries] = await Promise.all([
    supabase.rpc("my_earnings", { p_limit: limit }),
    createAdminClient().from("session_packs")
      .select("id, mode, kind, sessions, refunded_sessions, price_satang, venue_fee_satang, travel_fee_satang, subsidy_satang, voucher_off_satang, fee_pct, hold_days, paid_at, place_label, client:profiles!session_packs_client_id_fkey(full_name), gym:gyms(name)")
      .eq("trainer_id", trainerId).eq("status", "paid").order("paid_at", { ascending: false }).limit(limit),
    // day passes taken for sessions at partner gyms without a card there (README 6.39); none before that SQL is run
    createAdminClient().from("onsite_sessions")
      .select("id, starts_at, trainer_entry_satang, client:profiles!onsite_sessions_client_id_fkey(full_name), gym:gyms(name)")
      .eq("trainer_id", trainerId).gt("trainer_entry_satang", 0).in("status", ["done", "late_cancel", "no_show_client"]).order("starts_at", { ascending: false }).limit(limit),
  ]);
  const rows: IncomeRow[] = [
    ...((online.data ?? []) as EarningRow[]).filter((p) => p.paid_at).map((p) => onlineIncome(p, d)),
    ...((packs.data ?? []) as unknown as (Record<string, unknown> & { client: unknown; gym: unknown })[]).map((k) =>
      packIncome({
        id: k.id as string, mode: (k.mode as string | null) ?? null, kind: k.kind as string, sessions: Number(k.sessions), refunded_sessions: Number(k.refunded_sessions ?? 0),
        price_satang: Number(k.price_satang), venue_fee_satang: Number(k.venue_fee_satang ?? 0), travel_fee_satang: Number(k.travel_fee_satang ?? 0),
        subsidy_satang: Number(k.subsidy_satang ?? 0), voucher_off_satang: Number(k.voucher_off_satang ?? 0), fee_pct: Number(k.fee_pct), hold_days: Number(k.hold_days),
        paid_at: k.paid_at as string, client_name: (one(k.client) as { full_name: string } | null)?.full_name ?? null,
        place: (one(k.gym) as { name: string } | null)?.name ?? (k.place_label as string | null) ?? null,
      })),
    ...(entries.error ? [] : (entries.data ?? []) as unknown as (Record<string, unknown> & { client: unknown; gym: unknown })[]).map((s) => entryCost({
      id: s.id as string, starts_at: s.starts_at as string, trainer_entry_satang: Number(s.trainer_entry_satang),
      client_name: (one(s.client) as { full_name: string } | null)?.full_name ?? null, gym: (one(s.gym) as { name: string } | null)?.name ?? null,
    })),
  ];
  // held for an origin review (README 6.70; read on their own: those columns come with 20261221000000)
  const [hp, hk] = await Promise.all([
    createAdminClient().from("payments").select("id").eq("trainer_id", trainerId).eq("held_for_review", true).limit(200),
    createAdminClient().from("session_packs").select("id").eq("trainer_id", trainerId).eq("held_for_review", true).limit(200),
  ]);
  const held = new Set([...(hp.error ? [] : hp.data ?? []).map((r) => `p:${r.id}`), ...(hk.error ? [] : hk.data ?? []).map((r) => `k:${r.id}`)]);
  for (const r of rows) if (held.has(r.id)) { r.held = true; r.availableAt = "9999-12-31T00:00:00.000Z"; }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
