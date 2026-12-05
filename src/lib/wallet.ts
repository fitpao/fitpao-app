/**
 * กระเป๋ารายได้ (README 6.32): one wallet for a trainer who coaches online and trains people at the gym or at their
 * place. The balance has always been one (trainer_balance adds online payments and ที่ยิม packs, and one payout takes
 * from both); this is how the page tells the money apart by channel. Pure: the loader is wallet-data.ts.
 * Money in satang. Mirrors the SQL in trainer_balance.
 */
import { packParts } from "@/lib/onsite";

export type IncomeChannel = "online" | "gym" | "mobile";
export const CHANNELS: IncomeChannel[] = ["online", "gym", "mobile"];
export const CHANNEL_LABEL: Record<IncomeChannel, string> = { online: "เทรนออนไลน์", gym: "เทรนที่ยิม", mobile: "เทรนนอกสถานที่" };

export interface IncomeRow {
  id: string; channel: IncomeChannel; at: string; client: string; what: string;
  /** what the client paid */ paid: number; feePct: number; /** the trainer's after the fee (+ travel, all theirs) */ net: number;
  availableAt: string;
  /** held until an admin decides where the client came from (README 6.70): never withdrawable before that */
  held?: boolean;
}

const DAY = 86_400_000;
const after = (at: string, days: number) => new Date(Date.parse(at) + days * DAY).toISOString();

/** an online payment (my_earnings) */
export function onlineIncome(p: { id: string; client_name: string | null; amount_satang: number; paid_at: string; fee_pct: number | null; hold_days: number | null }, d: { feePct: number; holdDays: number }): IncomeRow {
  const feePct = Number(p.fee_pct ?? d.feePct);
  return {
    id: `p:${p.id}`, channel: "online", at: p.paid_at, client: p.client_name || "ลูกค้า", what: "แพ็กเกจออนไลน์", paid: p.amount_satang, feePct,
    net: p.amount_satang - Math.round((p.amount_satang * feePct) / 100), availableAt: after(p.paid_at, Number(p.hold_days ?? d.holdDays)),
  };
}

export interface PaidPack {
  id: string; mode: string | null; kind: string; sessions: number; refunded_sessions: number; price_satang: number; venue_fee_satang: number;
  travel_fee_satang: number | null; subsidy_satang: number | null; voucher_off_satang: number | null; fee_pct: number; hold_days: number; paid_at: string;
  client_name: string | null; place: string | null;
}
/** a paid ที่ยิม pack: the trainer's part after refunds less the fee, plus travel in full (as trainer_balance counts it) */
export function packIncome(k: PaidPack): IncomeRow {
  const parts = packParts({ ...k, travel_fee_satang: k.travel_fee_satang ?? 0, subsidy_satang: k.subsidy_satang ?? 0, voucher_off_satang: k.voucher_off_satang ?? 0 });
  const feePct = Number(k.fee_pct);
  const mobile = k.mode === "mobile";
  const left = k.sessions - k.refunded_sessions;
  return {
    id: `k:${k.id}`, channel: mobile ? "mobile" : "gym", at: k.paid_at, client: k.client_name || "ลูกค้า",
    what: `${k.kind === "trial" ? "ทดลอง 1 ครั้ง" : `แพ็ก ${left} ครั้ง`}${k.place ? ` · ${k.place}` : ""}`,
    paid: parts.trainer + parts.travel, feePct,
    net: parts.trainer - Math.round((parts.trainer * feePct) / 100) + parts.travel, availableAt: after(k.paid_at, Number(k.hold_days)),
  };
}

/** an outside trainer's day pass for a session at a partner gym where they have no card (README 6.39): money out */
export function entryCost(s: { id: string; starts_at: string; trainer_entry_satang: number; client_name: string | null; gym: string | null }): IncomeRow {
  return {
    id: `e:${s.id}`, channel: "gym", at: s.starts_at, client: s.client_name || "ลูกค้า", what: `บัตร 1 วัน${s.gym ? ` ${s.gym}` : ""} (ยังไม่เป็นสมาชิกยิม)`,
    paid: -s.trainer_entry_satang, feePct: 0, net: -s.trainer_entry_satang, availableAt: s.starts_at,
  };
}

/** months as YYYY-MM, oldest first, ending with today's */
export function lastMonths(today: string, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - (n - 1 - i));
    return d.toISOString().slice(0, 7);
  });
}
/** Bangkok month of a timestamp */
export const monthOf = (at: string) => new Date(Date.parse(at) + 7 * 3600_000).toISOString().slice(0, 7);

/** net per channel (and the count) for the rows given */
export function byChannel(rows: IncomeRow[]) {
  const out = Object.fromEntries(CHANNELS.map((c) => [c, { net: 0, count: 0 }])) as Record<IncomeChannel, { net: number; count: number }>;
  for (const r of rows) { out[r.channel].net += r.net; if (r.net > 0) out[r.channel].count++; }
  return out;
}
/** net per month, split online / ที่ยิม (gym + outside), for the chart */
export function monthlySplit(rows: IncomeRow[], months: string[]) {
  return months.map((m) => {
    const inM = rows.filter((r) => monthOf(r.at) === m);
    const online = inM.filter((r) => r.channel === "online").reduce((a, r) => a + r.net, 0);
    const onsite = inM.filter((r) => r.channel !== "online").reduce((a, r) => a + r.net, 0);
    return { month: m, online, onsite, total: online + onsite, count: inM.length };
  });
}
