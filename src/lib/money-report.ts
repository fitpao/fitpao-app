/**
 * The admin's money report (phase 2–3, step 7; pure, tested in money-report.test.ts). For one month — counted in the
 * month the client paid, Bangkok time — what was sold through each channel and who got what, using the fee frozen on
 * each sale (changing fees later doesn't rewrite past months). Money in satang.
 *
 *  - online     coaching packages: the trainer's share after the fee; no coach → all to the platform ("house")
 *  - onsite     session packs: the trainer's part (what the client paid + festival subsidy + partner code, less unused
 *               sessions refunded) less the trainer's fee, travel fees in full; the gym's entry part less the gym fee
 *  - gym        day passes, memberships, trainer passes, the gym's PT: what the client paid + subsidy + code, less the fee
 *  - ads        all to the platform
 * Cash in (clients + partners' codes) = out (trainers + gyms + platform); festival subsidies are the platform's cost.
 */
import { bangkok } from "@/lib/onsite";

export interface OnlineRow { amount_satang: number; fee_pct: number | null; paid_at: string | null; status: string; trainer_id: string | null; hold_days?: number | null }
export interface PackRow {
  trainer_id: string; gym_id: string | null; price_satang: number; subsidy_satang: number; voucher_off_satang: number; venue_fee_satang: number; travel_fee_satang: number;
  sessions: number; refunded_sessions: number; fee_pct: number | null; gym_fee_pct: number | null; paid_at: string | null; status: string;
}
export interface GymOrderRow { gym_id: string; kind: string; price_satang: number; subsidy_satang: number; voucher_off_satang: number; fee_pct: number | null; paid_at: string | null; status: string }
export interface AdRow { gym_id: string | null; trainer_id: string | null; amount_satang: number; paid_at: string | null }
/** an outside trainer's day pass for a session held at a partner gym (README 6.39): from the trainer's pay to the gym */
export interface EntryRow { gym_id: string; trainer_id: string; trainer_entry_satang: number; gym_fee_pct: number | null; starts_at: string }
export interface MoneyRows { online: OnlineRow[]; packs: PackRow[]; gymOrders: GymOrderRow[]; ads: AdRow[]; entries?: EntryRow[] }

export interface TrainerMoney {
  trainerId: string;
  online: { n: number; gross: number; fee: number; net: number };
  onsite: { n: number; sessions: number; gross: number; fee: number; travel: number; net: number };
  net: number;
}
export interface GymMoney {
  gymId: string;
  day: { n: number; gross: number }; member: { n: number; gross: number }; trainer: { n: number; gross: number }; pt: { n: number; gross: number };
  venue: { sessions: number; gross: number };
  gross: number; fee: number; net: number;
}
export interface MonthMoney {
  month: string;
  trainers: TrainerMoney[]; gyms: GymMoney[];
  platform: { online: number; house: number; onsite: number; gym: number; ads: number; subsidy: number; total: number };
  /** cash the clients paid, and partner codes to bill partners for */ clientsPaid: number; codes: number;
  toTrainers: number; toGyms: number;
  counts: { online: number; packs: number; gymOrders: number; ads: number };
}

const fee = (amount: number, pct: number | null | undefined, fallback = 20) => Math.round((amount * Number(pct ?? fallback)) / 100);
export const monthOf = (iso: string) => bangkok(iso).date.slice(0, 7);

/** the trainer's and the gym's parts of a pack after unused sessions were refunded */
export function packSplit(row: PackRow) {
  // columns added in later migrations default to 0 (read defensively)
  const k = { ...row, subsidy_satang: row.subsidy_satang ?? 0, voucher_off_satang: row.voucher_off_satang ?? 0, travel_fee_satang: row.travel_fee_satang ?? 0, venue_fee_satang: row.venue_fee_satang ?? 0, refunded_sessions: row.refunded_sessions ?? 0 };
  const left = k.sessions - k.refunded_sessions;
  const gross = k.price_satang + k.subsidy_satang + k.voucher_off_satang;
  const part = gross - Math.round((gross * k.refunded_sessions) / k.sessions);
  const travel = k.travel_fee_satang * left;
  const venue = k.venue_fee_satang * left;
  // what the client paid that wasn't refunded (the trainer's part, entry and travel)
  const paid = k.price_satang - Math.round((k.price_satang * k.refunded_sessions) / k.sessions) + venue + travel;
  const code = k.voucher_off_satang - Math.round((k.voucher_off_satang * k.refunded_sessions) / k.sessions);
  const subsidy = k.subsidy_satang - Math.round((k.subsidy_satang * k.refunded_sessions) / k.sessions);
  return { part, partFee: fee(part, k.fee_pct, 20), travel, venue, venueFee: fee(venue, k.gym_fee_pct, 15), paid, code, subsidy, sessions: left };
}

export function monthMoney(rows: MoneyRows, month: string): MonthMoney {
  const trainers = new Map<string, TrainerMoney>();
  const gyms = new Map<string, GymMoney>();
  const T = (id: string) => trainers.get(id) ?? (trainers.set(id, { trainerId: id, online: { n: 0, gross: 0, fee: 0, net: 0 }, onsite: { n: 0, sessions: 0, gross: 0, fee: 0, travel: 0, net: 0 }, net: 0 }), trainers.get(id)!);
  const G = (id: string) => gyms.get(id) ?? (gyms.set(id, { gymId: id, day: { n: 0, gross: 0 }, member: { n: 0, gross: 0 }, trainer: { n: 0, gross: 0 }, pt: { n: 0, gross: 0 }, venue: { sessions: 0, gross: 0 }, gross: 0, fee: 0, net: 0 }), gyms.get(id)!);
  const out: MonthMoney = { month, trainers: [], gyms: [], platform: { online: 0, house: 0, onsite: 0, gym: 0, ads: 0, subsidy: 0, total: 0 }, clientsPaid: 0, codes: 0, toTrainers: 0, toGyms: 0, counts: { online: 0, packs: 0, gymOrders: 0, ads: 0 } };
  const inMonth = (iso: string | null) => !!iso && monthOf(iso) === month;

  for (const p of rows.online) {
    if (p.status !== "succeeded" || !inMonth(p.paid_at)) continue;
    out.counts.online++;
    out.clientsPaid += p.amount_satang;
    if (!p.trainer_id) { out.platform.house += p.amount_satang; continue; }
    const f = fee(p.amount_satang, p.fee_pct);
    const t = T(p.trainer_id);
    t.online.n++; t.online.gross += p.amount_satang; t.online.fee += f; t.online.net += p.amount_satang - f;
    out.platform.online += f;
  }
  for (const k of rows.packs) {
    if (k.status !== "paid" || !inMonth(k.paid_at)) continue;
    const s = packSplit(k);
    out.counts.packs++;
    out.clientsPaid += s.paid; out.codes += s.code; out.platform.subsidy += s.subsidy;
    const t = T(k.trainer_id);
    t.onsite.n++; t.onsite.sessions += s.sessions; t.onsite.gross += s.part; t.onsite.fee += s.partFee; t.onsite.travel += s.travel; t.onsite.net += s.part - s.partFee + s.travel;
    out.platform.onsite += s.partFee;
    if (k.gym_id && s.venue) {
      const g = G(k.gym_id);
      g.venue.sessions += s.sessions; g.venue.gross += s.venue; g.gross += s.venue; g.fee += s.venueFee; g.net += s.venue - s.venueFee;
      out.platform.gym += s.venueFee;
    }
  }
  for (const raw of rows.gymOrders) {
    if (raw.status !== "paid" || !inMonth(raw.paid_at)) continue;
    const o = { ...raw, subsidy_satang: raw.subsidy_satang ?? 0, voucher_off_satang: raw.voucher_off_satang ?? 0 };
    const gross = o.price_satang + o.subsidy_satang + o.voucher_off_satang;
    const f = fee(gross, o.fee_pct, 15);
    out.counts.gymOrders++;
    out.clientsPaid += o.price_satang; out.codes += o.voucher_off_satang; out.platform.subsidy += o.subsidy_satang;
    const g = G(o.gym_id);
    const k = (["day", "member", "trainer", "pt"].includes(o.kind) ? o.kind : "day") as "day" | "member" | "trainer" | "pt";
    g[k].n++; g[k].gross += gross; g.gross += gross; g.fee += f; g.net += gross - f;
    out.platform.gym += f;
  }
  // outside trainers' day passes: off the trainer's net, to the gym (less the gym fee), in the month the session was held
  for (const e of rows.entries ?? []) {
    if (!inMonth(e.starts_at) || !(e.trainer_entry_satang > 0)) continue;
    const f = fee(e.trainer_entry_satang, e.gym_fee_pct, 15);
    T(e.trainer_id).onsite.net -= e.trainer_entry_satang;
    const g = G(e.gym_id);
    g.venue.sessions++; g.venue.gross += e.trainer_entry_satang; g.gross += e.trainer_entry_satang; g.fee += f; g.net += e.trainer_entry_satang - f;
    out.platform.gym += f;
  }
  for (const a of rows.ads) {
    if (!inMonth(a.paid_at)) continue;
    out.counts.ads++;
    out.clientsPaid += a.amount_satang;
    out.platform.ads += a.amount_satang;
  }
  out.trainers = [...trainers.values()].map((t) => ({ ...t, net: t.online.net + t.onsite.net })).sort((a, b) => b.net - a.net);
  out.gyms = [...gyms.values()].sort((a, b) => b.net - a.net);
  out.toTrainers = out.trainers.reduce((a, t) => a + t.net, 0);
  out.toGyms = out.gyms.reduce((a, g) => a + g.net, 0);
  const p = out.platform;
  p.total = p.online + p.house + p.onsite + p.gym + p.ads - p.subsidy;
  return out;
}

/** money owed to trainers and gyms right now: still in the hold, free to withdraw, and asked for (being transferred) */
export interface HoldRow { net: number; paid_at: string; hold_days: number }
export function sellerMoney(rows: HoldRow[], payouts: { status: string; amount_satang: number }[], now = Date.now()) {
  let pending = 0, cleared = 0;
  for (const r of rows) {
    if (Date.parse(r.paid_at) + r.hold_days * 86_400_000 <= now) cleared += r.net;
    else pending += r.net;
  }
  const processing = payouts.filter((p) => p.status === "processing").reduce((a, p) => a + p.amount_satang, 0);
  const paid = payouts.filter((p) => p.status === "paid").reduce((a, p) => a + p.amount_satang, 0);
  return { pending, available: Math.max(0, cleared - processing - paid), processing, paid };
}
/** every seller's earning with its hold, from the same rows (for sellerMoney) */
export function holdRows(rows: MoneyRows): HoldRow[] {
  const out: HoldRow[] = [];
  for (const p of rows.online) if (p.status === "succeeded" && p.paid_at && p.trainer_id) out.push({ net: p.amount_satang - fee(p.amount_satang, p.fee_pct), paid_at: p.paid_at, hold_days: p.hold_days ?? 7 });
  for (const k of rows.packs as (PackRow & { hold_days?: number | null; gym_hold_days?: number | null })[]) {
    if (k.status !== "paid" || !k.paid_at) continue;
    const s = packSplit(k);
    out.push({ net: s.part - s.partFee + s.travel, paid_at: k.paid_at, hold_days: k.hold_days ?? 7 });
    if (k.gym_id && s.venue) out.push({ net: s.venue - s.venueFee, paid_at: k.paid_at, hold_days: k.gym_hold_days ?? 3 });
  }
  for (const o of rows.gymOrders as (GymOrderRow & { hold_days?: number | null })[]) {
    if (o.status !== "paid" || !o.paid_at) continue;
    const gross = o.price_satang + (o.subsidy_satang ?? 0) + (o.voucher_off_satang ?? 0);
    out.push({ net: gross - fee(gross, o.fee_pct, 15), paid_at: o.paid_at, hold_days: o.hold_days ?? 3 });
  }
  return out;
}

/** CSV for the accountant (UTF-8 with BOM so Excel reads Thai) */
export function toCsv(head: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    if (typeof v === "number") return String(v);
    const s = v;
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
  };
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
