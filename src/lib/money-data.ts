import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MoneyRows } from "@/lib/money-report";

/** every sale the money report needs (all-time: the held-money figure needs them; fine up to tens of thousands of rows) */
export async function loadMoneyRows(): Promise<MoneyRows> {
  const db = createAdminClient();
  const [online, packs, orders, ads, entries] = await Promise.all([
    db.from("payments").select("amount_satang, fee_pct, hold_days, paid_at, status, trainer_id").in("status", ["succeeded", "refunded"]).not("paid_at", "is", null).limit(50000),
    db.from("session_packs").select("trainer_id, gym_id, price_satang, subsidy_satang, voucher_off_satang, venue_fee_satang, travel_fee_satang, sessions, refunded_sessions, fee_pct, gym_fee_pct, hold_days, gym_hold_days, paid_at, status").eq("status", "paid").limit(50000),
    db.from("gym_orders").select("gym_id, kind, price_satang, subsidy_satang, voucher_off_satang, fee_pct, hold_days, paid_at, status").in("status", ["paid", "refunded"]).limit(50000),
    db.from("ads").select("gym_id, trainer_id, amount_satang, paid_at").not("paid_at", "is", null).limit(50000),
    // outside trainers' day passes (README 6.39); none before that SQL is run
    db.from("onsite_sessions").select("gym_id, trainer_id, trainer_entry_satang, starts_at, pack:session_packs(gym_fee_pct)").gt("trainer_entry_satang", 0).in("status", ["done", "late_cancel", "no_show_client"]).limit(50000),
  ]);
  const entryRows = (entries.error ? [] : entries.data ?? []).map((e) => ({ gym_id: e.gym_id as string, trainer_id: e.trainer_id as string, trainer_entry_satang: Number(e.trainer_entry_satang), starts_at: e.starts_at as string, gym_fee_pct: ((Array.isArray(e.pack) ? e.pack[0] : e.pack) as { gym_fee_pct: number | null } | null)?.gym_fee_pct ?? null }));
  return { online: (online.data ?? []) as MoneyRows["online"], packs: (packs.data ?? []) as MoneyRows["packs"], gymOrders: (orders.data ?? []) as MoneyRows["gymOrders"], ads: (ads.data ?? []) as MoneyRows["ads"], entries: entryRows };
}

export async function namesOf(trainerIds: string[], gymIds: string[]) {
  const db = createAdminClient();
  const [{ data: ps }, { data: gs }] = await Promise.all([
    trainerIds.length ? db.from("profiles").select("id, full_name").in("id", trainerIds) : Promise.resolve({ data: [] }),
    gymIds.length ? db.from("gyms").select("id, name").in("id", gymIds) : Promise.resolve({ data: [] }),
  ]);
  return { trainer: new Map((ps ?? []).map((p) => [p.id as string, (p.full_name as string) || "เทรนเนอร์"])), gym: new Map((gs ?? []).map((g) => [g.id as string, g.name as string])) };
}
