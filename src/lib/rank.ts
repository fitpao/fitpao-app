// Trainer rank Bronze → Platinum: rewards keeping clients (renewals) and looking after them (service), not only sales.
// Used by the trainer pages (with the trainer's own RLS client) and by applyPaymentEvent (admin client)
// to freeze the platform fee and payout hold on each payment.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween, todayISO, toLocalISODate } from "@/lib/dates";
import { PAID_STATUSES } from "@/lib/subscription";
import { effectivePricing, parsePricing, rankTable, upcomingTable } from "@/lib/pricing";

export type Rank = "bronze" | "silver" | "gold" | "platinum";
export const RANK_ORDER: Rank[] = ["bronze", "silver", "gold", "platinum"];
export const RANK_WINDOW_DAYS = 90;

export interface RankSpec {
  label: string;
  color: string;
  soft: string;
  /** platform fee on each client payment, % */
  feePct: number;
  /** days after the client pays before the money can be withdrawn */
  holdDays: number;
  courseDiscountPct: number;
  perks: string[];
  /** all four must be met over the last 90 days; revenue in satang */
  need: { active: number; revenue: number; renewal: number; service: number };
}

/** One place to tune the programme. feePct / holdDays here are the starting values: the admin changes them at
 *  /admin/pricing (platform_pricing), and standingFrom() takes the live table. */
export const RANKS: Record<Rank, RankSpec> = {
  bronze: {
    label: "Bronze", color: "#9a5b2a", soft: "#f7e9dd", feePct: 20, holdDays: 7, courseDiscountPct: 0,
    perks: ["เครื่องมือครบ: โปรแกรม อาหาร ติดตามลูกค้า แชท", "รับเงินผ่านแอป ไม่ต้องทวงลูกค้า"],
    need: { active: 0, revenue: 0, renewal: 0, service: 0 },
  },
  silver: {
    label: "Silver", color: "#5f6b7a", soft: "#eceff3", feePct: 17, holdDays: 5, courseDiscountPct: 10,
    perks: ["ป้าย Silver บนโปรไฟล์โค้ช", "ส่วนลดคอร์สอบรมและต่ออายุใบเซอร์ 10%"],
    need: { active: 3, revenue: 2_000_000, renewal: 40, service: 60 },
  },
  gold: {
    label: "Gold", color: "#8a6400", soft: "#fdf3d3", feePct: 14, holdDays: 3, courseDiscountPct: 20,
    perks: ["ขึ้นก่อนในหน้าค้นหาโค้ช", "ได้รับลูกค้าใหม่จากแพลตฟอร์มก่อน", "ส่วนลดคอร์สอบรมและต่ออายุใบเซอร์ 20%"],
    need: { active: 8, revenue: 6_000_000, renewal: 55, service: 75 },
  },
  platinum: {
    label: "Platinum", color: "#3d4f8a", soft: "#e6eafa", feePct: 10, holdDays: 1, courseDiscountPct: 30,
    perks: ["อยู่บนสุดในหน้าค้นหาโค้ช พร้อมป้าย Platinum", "ผู้ดูแลบัญชีส่วนตัว", "ร่วมแคมเปญและคอนเทนต์กับแพลตฟอร์ม", "ส่วนลดคอร์สอบรมและต่ออายุใบเซอร์ 30%"],
    need: { active: 15, revenue: 15_000_000, renewal: 70, service: 90 },
  },
};

export interface ServicePart { key: string; label: string; ok: number; total: number }
export interface RankStats {
  active: number;
  revenue: number;
  /** null until some client's package has ended */
  renewal: number | null;
  renewed: number;
  ended: number;
  /** null when there is nothing to score yet */
  service: number | null;
  parts: ServicePart[];
}

/** A metric with no data yet doesn't hold a new coach back */
export const meets = (st: RankStats, r: Rank) => {
  const n = RANKS[r].need;
  return st.active >= n.active && st.revenue >= n.revenue && (st.renewal ?? 100) >= n.renewal && (st.service ?? 100) >= n.service;
};
export const rankOf = (st: RankStats): Rank => [...RANK_ORDER].reverse().find((r) => meets(st, r)) ?? "bronze";
export const nextRank = (r: Rank): Rank | null => RANK_ORDER[RANK_ORDER.indexOf(r) + 1] ?? null;

const DAY = 86_400_000;
const t = (ts: string | null) => (ts ? new Date(ts).getTime() : 0);

/** Reads only what the trainer may see (works with the trainer's RLS client or the admin client) */
export async function loadRankStats(supabase: SupabaseClient, trainerId: string, now = Date.now()): Promise<RankStats> {
  const today = todayISO();
  const { data: rels } = await supabase
    .from("coaching_relationships")
    .select("id, client_id, started_at")
    .eq("trainer_id", trainerId)
    .eq("status", "active");
  const relRows = (rels ?? []) as { id: string; client_id: string; started_at: string }[];
  const ids = relRows.map((r) => r.client_id);
  const none = ["00000000-0000-0000-0000-000000000000"]; // keeps `.in()` valid when the coach has no clients
  const since90 = new Date(now - RANK_WINDOW_DAYS * DAY).toISOString();

  const [subsRes, payRes, woRes, fcRes, msgRes, repRes] = await Promise.all([
    supabase.from("subscriptions").select("client_id, current_period_start, current_period_end, upgrade_of").in("client_id", ids.length ? ids : none).in("status", PAID_STATUSES),
    supabase.from("payments").select("amount_satang").eq("trainer_id", trainerId).eq("status", "succeeded").gte("paid_at", since90),
    supabase.from("workouts").select("client_id").in("client_id", ids.length ? ids : none).gte("scheduled_date", today).lte("scheduled_date", addDays(today, 7)),
    supabase.from("form_checks").select("client_id, status, created_at, reviewed_at").in("client_id", ids.length ? ids : none).gte("created_at", new Date(now - 30 * DAY).toISOString()),
    supabase.from("messages").select("relationship_id, sender_id").in("relationship_id", relRows.length ? relRows.map((r) => r.id) : none).is("read_at", null).lt("created_at", new Date(now - DAY).toISOString()),
    supabase.from("progress_reports").select("client_id, created_at").in("client_id", ids.length ? ids : none).order("created_at", { ascending: false }),
  ]);
  const subs = (subsRes.data ?? []) as { client_id: string; current_period_start: string | null; current_period_end: string | null; upgrade_of?: string | null }[];
  // an athlete upgrade ends together with the package it upgrades: it is neither a renewal nor a package that ended
  const periods = subs.filter((s) => !s.upgrade_of);

  const activeIds = ids.filter((id) => subs.some((s) => s.client_id === id && t(s.current_period_start) <= now && t(s.current_period_end) > now));
  const revenue = ((payRes.data ?? []) as { amount_satang: number }[]).reduce((a, p) => a + p.amount_satang, 0);

  // renewal: packages that ended in the last 180 days, and whether another started within 7 days of the end
  let ended = 0, renewed = 0;
  for (const s of periods) {
    const end = t(s.current_period_end);
    if (!end || end > now || now - end > 180 * DAY) continue;
    ended++;
    if (periods.some((x) => x !== s && x.client_id === s.client_id && t(x.current_period_start) >= t(s.current_period_start) && t(x.current_period_start) <= end + 7 * DAY)) renewed++;
  }

  const planned = new Set(((woRes.data ?? []) as { client_id: string }[]).map((w) => w.client_id));
  // only paying clients count, so nobody can sink a coach's score (and raise their fee) by joining free and flooding clips
  const clips = ((fcRes.data ?? []) as { client_id: string; status: string; created_at: string; reviewed_at: string | null }[]).filter((f) => activeIds.includes(f.client_id));
  const lateClips = clips.filter((f) => (f.reviewed_at ? t(f.reviewed_at) : now) - t(f.created_at) > 2 * DAY).length;
  const waiting = new Set(((msgRes.data ?? []) as { relationship_id: string; sender_id: string }[]).filter((m) => m.sender_id !== trainerId).map((m) => m.relationship_id));
  const lastReport = new Map<string, string>();
  ((repRes.data ?? []) as { client_id: string; created_at: string }[]).forEach((r) => lastReport.has(r.client_id) || lastReport.set(r.client_id, r.created_at));
  const activeRels = relRows.filter((r) => activeIds.includes(r.client_id));
  const reportOnTime = activeRels.filter((r) => daysBetween(toLocalISODate(lastReport.get(r.client_id) ?? r.started_at), today) <= 35).length;

  const parts: ServicePart[] = [
    { key: "plan", label: "ลูกค้ามีโปรแกรมฝึกใน 7 วันข้างหน้า", ok: activeIds.filter((id) => planned.has(id)).length, total: activeIds.length },
    { key: "clips", label: "ตรวจฟอร์มภายใน 48 ชม.", ok: clips.length - lateClips, total: clips.length },
    { key: "reply", label: "ตอบแชทภายใน 24 ชม.", ok: activeRels.filter((r) => !waiting.has(r.id)).length, total: activeRels.length },
    { key: "report", label: "ส่งสรุปรายเดือนตรงรอบ (ช้าได้ไม่เกิน 7 วัน)", ok: reportOnTime, total: activeRels.length },
  ];
  const scored = parts.filter((p) => p.total > 0);
  const service = scored.length ? Math.round((scored.reduce((a, p) => a + p.ok / p.total, 0) / scored.length) * 100) : null;
  return { active: activeIds.length, revenue, renewal: ended ? Math.round((renewed / ended) * 100) : null, renewed, ended, service, parts };
}

/** Special terms an admin set for one trainer (table trainer_terms) */
export interface TrainerTerms {
  fee_pct: number | null;
  hold_days: number | null;
  rank: Rank | null;
  /** floor = at least this rank (performance can lift it), fixed = exactly this rank */
  rank_mode: "floor" | "fixed";
  /** last day the terms apply (inclusive); null = no end */
  until: string | null;
}

export interface Standing {
  rank: Rank;
  /** what the numbers alone earn */
  earned: Rank;
  feePct: number;
  holdDays: number;
  /** the special terms in force today, if any */
  terms: TrainerTerms | null;
}

export type FeeTable = Record<Rank, { feePct: number; holdDays: number }>;
const DEFAULT_TABLE = Object.fromEntries(RANK_ORDER.map((r) => [r, { feePct: RANKS[r].feePct, holdDays: RANKS[r].holdDays }])) as FeeTable;

/** Rank, fee and payout hold after the admin's special terms (pure: tested in phase-a.test.ts).
 *  `table` is the admin's fee table for the channel (online by default); without it, the starting values. */
export function standingFrom(earned: Rank, terms: TrainerTerms | null, today: string, table: FeeTable = DEFAULT_TABLE): Standing {
  const live = terms && (!terms.until || today <= terms.until) ? terms : null;
  let rank = earned;
  if (live?.rank && RANK_ORDER.includes(live.rank))
    rank = live.rank_mode === "fixed" || RANK_ORDER.indexOf(live.rank) > RANK_ORDER.indexOf(earned) ? live.rank : earned;
  const fee = live?.fee_pct != null ? Number(live.fee_pct) : NaN;
  const hold = live?.hold_days != null ? Number(live.hold_days) : NaN;
  return {
    rank,
    earned,
    feePct: Number.isFinite(fee) && fee >= 0 && fee <= 50 ? fee : table[rank].feePct,
    holdDays: Number.isInteger(hold) && hold >= 0 && hold <= 30 ? hold : table[rank].holdDays,
    terms: live,
  };
}

/** Reads only the columns a trainer may see, so it works with the trainer's own client or the admin client */
export async function loadTerms(supabase: SupabaseClient, trainerId: string): Promise<TrainerTerms | null> {
  const { data } = await supabase.from("trainer_terms").select("fee_pct, hold_days, rank, rank_mode, until").eq("trainer_id", trainerId).maybeSingle();
  return (data as TrainerTerms | null) ?? null;
}

/** the admin's fee table in force today (platform_pricing), read with whichever client the caller has; defaults if
 *  unreadable. `upcoming` = a dated change not in force yet, with its table, so pages can tell trainers ahead. */
export async function loadFeeTable(supabase: SupabaseClient, ch: "online" | "onsite" = "online"): Promise<{ table: FeeTable; upcoming: { from: string; table: FeeTable } | null }> {
  const { data, error } = await supabase.from("platform_pricing").select("config").eq("id", 1).maybeSingle();
  const now = effectivePricing(parsePricing(error ? {} : data?.config ?? {}), todayISO());
  return { table: rankTable(now, ch), upcoming: upcomingTable(now, ch) };
}

export async function loadRank(supabase: SupabaseClient, trainerId: string, ch: "online" | "onsite" = "online"): Promise<Standing & { stats: RankStats; table: FeeTable; upcoming: { from: string; table: FeeTable } | null }> {
  const [stats, terms, fees] = await Promise.all([loadRankStats(supabase, trainerId), loadTerms(supabase, trainerId), loadFeeTable(supabase, ch)]);
  return { ...standingFrom(rankOf(stats), terms, todayISO(), fees.table), stats, table: fees.table, upcoming: fees.upcoming };
}
