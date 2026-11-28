/**
 * What the admin sets at หลังบ้าน → ตั้งราคาและค่าธรรมเนียม (/admin/pricing), stored as one JSON row in
 * platform_pricing. Safe to import in the browser (no database code here; the server loader is in pricing-data.ts).
 *
 *  - fee / hold      platform fee (%) and payout hold (days) by trainer rank, for online coaching and ที่ยิม apart.
 *                    A payment keeps the fee it was paid under (payments.fee_pct), so changes apply to new sales only.
 *  - session         ที่ยิม prices: the standard price per rank (ราคากลาง) for trainers below `ownFrom`, the range
 *                    trainers from `ownFrom` up may price in, pack discounts, the most a trainer may charge to travel.
 *  - gym             the platform fee on what gyms sell in the app, the hold before gyms can withdraw, price ranges.
 *  - monthly         เหมารายเดือน at a gym (README 6.34): the standard monthly price per rank, the plans (months and %
 *                    off; the admin adds, edits and removes them), the range trainers from `ownFrom` up may price in.
 *                    Any number of days a month, one session a day.
 *  - session.packs   the packs by the session the admin sells (README 6.36): 1 (the trial) and any sizes up to 100
 *                    sessions, each with its % off and how many days it lasts; the admin adds, edits and removes them.
 *
 * The onsite and gym parts are used from steps 2–3 of the phase 2–3 move; they are kept here now so the admin
 * can set them before those parts open. Money in satang.
 *
 * Fee changes on a live channel can be dated ahead (`next`): the trainer agreement promises 30 days' notice of
 * changes, so a rise must start at least NOTICE_DAYS out; a cut may start today. Until `next.from` everyone keeps
 * the current values; from that day effectivePricing() uses the new ones (no job needed: it's decided on read).
 */
import type { Rank } from "@/lib/rank";
import { addDays } from "@/lib/dates";

export type Channel = "online" | "onsite";
export const PRICING_RANKS: Rank[] = ["bronze", "silver", "gold", "platinum"];
export interface PricingCfg {
  fee: Record<Channel, Record<Rank, number>>;
  hold: Record<Channel, Record<Rank, number>>;
  session: {
    standard: Record<Rank, { rate: number; trial: number }>;
    /** trainers from this rank up set their own price; "none" = everyone on the standard price */
    ownFrom: Rank | "none";
    rateMin: number; rateMax: number; trialMin: number;
    /** the packs on sale (1 = the trial, always there), smallest first */ packs: PackOption[];
    travelMax: number;
    /** the biggest pack each rank may sell (README 6.35: a trainer is paid the whole pack, so a new one can't take a lot up front) */
    maxPack: Record<Rank, number>;
    /** days after paying in which a client who changed their mind gets it all back if no session was used; the
     *  trainer's and the gym's money waits at least this long (README 6.35). 0 = off */
    coolingOffDays: number;
  };
  gym: { feePct: number; holdDays: number; passMin: number; passMax: number; memberMin: number; venueMax: number; /** the most a gym may charge a month for monthly plans */ venueMonthMax: number };
  /** เหมารายเดือน at a gym: unlimited days, one session a day, for 1–12 months */
  monthly: { on: boolean; standard: Record<Rank, number>; plans: MonthlyPlan[]; min: number; max: number; /** the longest plan each rank may sell */ maxMonths: Record<Rank, number> };
  /** fees and holds that start on a later date (see the top of this file) */
  next: FeeSet & { from: string } | null;
}
/** a pack by the session the admin sells: how many sessions, the % off the session price, the days it lasts after paying */
export interface PackOption { sessions: number; off: number; days: number }
export const PACK_MAX_SESSIONS = 100;
export const MAX_PACK_OPTIONS = 8;
export const DEFAULT_PACKS: PackOption[] = [
  { sessions: 1, off: 0, days: 14 }, { sessions: 10, off: 5, days: 45 }, { sessions: 20, off: 10, days: 90 },
  { sessions: 30, off: 12, days: 120 }, { sessions: 40, off: 14, days: 150 }, { sessions: 50, off: 15, days: 180 },
];
/** a monthly plan the admin sells: how many months and the % off the monthly price */
export interface MonthlyPlan { months: number; off: number }
export const MONTHLY_MAX_MONTHS = 12;
export const MONTHLY_MAX_PLANS = 6;
/** the parts of the config that a fee change can schedule */
export interface FeeSet { fee: PricingCfg["fee"]; hold: PricingCfg["hold"]; gymFeePct: number; gymHoldDays: number }
export const NOTICE_DAYS = 30;
export const PRICING_MISSING = "ยังไม่ได้รันไฟล์ SQL 20261116000000_phase2_foundation.sql ใน Supabase หน้านี้จึงยังบันทึกไม่ได้ (ระบบใช้ค่าเริ่มต้นอยู่)";

/** the values the app ran on before this page existed (same as RANKS in rank.ts) */
export const defaultPricing = (): PricingCfg => ({
  fee: { online: { bronze: 20, silver: 17, gold: 14, platinum: 10 }, onsite: { bronze: 20, silver: 17, gold: 14, platinum: 10 } },
  hold: { online: { bronze: 7, silver: 5, gold: 3, platinum: 1 }, onsite: { bronze: 7, silver: 5, gold: 3, platinum: 1 } },
  session: {
    standard: { bronze: { rate: 70000, trial: 30000 }, silver: { rate: 90000, trial: 45000 }, gold: { rate: 120000, trial: 60000 }, platinum: { rate: 150000, trial: 75000 } },
    ownFrom: "gold",
    rateMin: 30000, rateMax: 500000, trialMin: 10000, travelMax: 50000,
    packs: DEFAULT_PACKS.map((x) => ({ ...x })),
    maxPack: { bronze: 10, silver: 20, gold: 30, platinum: 50 },
    coolingOffDays: 7,
  },
  gym: { feePct: 15, holdDays: 3, passMin: 2000, passMax: 300000, memberMin: 30000, venueMax: 50000, venueMonthMax: 500000 },
  monthly: {
    on: true,
    standard: { bronze: 600000, silver: 800000, gold: 1000000, platinum: 1300000 },
    plans: [{ months: 1, off: 0 }, { months: 3, off: 5 }, { months: 6, off: 10 }],
    min: 200000, max: 5000000,
    maxMonths: { bronze: 1, silver: 3, gold: 6, platinum: 12 },
  },
  next: null,
});

// ---------------------------------------------------------------- reading a stored config safely
const num = (v: unknown, min: number, max: number, fallback: number, int = false) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max && (!int || Number.isInteger(n)) ? n : fallback;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isRank = (v: unknown): v is Rank => typeof v === "string" && (PRICING_RANKS as string[]).includes(v);

/** Whatever is in the row (old, partial or hand-edited), the app gets a complete, in-range config */
export function parsePricing(raw: unknown): PricingCfg {
  const d = defaultPricing();
  const r = obj(raw);
  const out = defaultPricing();
  for (const ch of ["online", "onsite"] as Channel[]) {
    const fee = obj(obj(r.fee)[ch]), hold = obj(obj(r.hold)[ch]);
    for (const k of PRICING_RANKS) {
      out.fee[ch][k] = num(fee[k], 0, 50, d.fee[ch][k]);
      out.hold[ch][k] = num(hold[k], 0, 30, d.hold[ch][k], true);
    }
  }
  const s = obj(r.session), st = obj(s.standard);
  for (const k of PRICING_RANKS) {
    const x = obj(st[k]);
    const rate = num(x.rate, 100, 10_000_000, d.session.standard[k].rate, true);
    out.session.standard[k] = { rate, trial: Math.min(rate, num(x.trial, 100, 10_000_000, d.session.standard[k].trial, true)) };
  }
  out.session.ownFrom = s.ownFrom === "none" || isRank(s.ownFrom) ? (s.ownFrom as Rank | "none") : d.session.ownFrom;
  out.session.rateMin = num(s.rateMin, 100, 10_000_000, d.session.rateMin, true);
  out.session.rateMax = Math.max(out.session.rateMin, num(s.rateMax, 100, 10_000_000, d.session.rateMax, true));
  // no free trials: a trial session always costs something (at least ฿1)
  out.session.trialMin = num(s.trialMin, 100, 10_000_000, d.session.trialMin, true);
  out.session.packs = Array.isArray(s.packs) ? parsePacks(s.packs) : legacyPacks(s);
  out.session.travelMax = num(s.travelMax, 0, 1_000_000, d.session.travelMax, true);
  const mp = obj(s.maxPack);
  for (const k of PRICING_RANKS) out.session.maxPack[k] = num(mp[k], 1, PACK_MAX_SESSIONS, d.session.maxPack[k], true);
  out.session.coolingOffDays = num(s.coolingOffDays, 0, 30, d.session.coolingOffDays, true);
  const g = obj(r.gym);
  out.gym.feePct = num(g.feePct, 0, 50, d.gym.feePct);
  out.gym.holdDays = num(g.holdDays, 0, 30, d.gym.holdDays, true);
  out.gym.passMin = num(g.passMin, 100, 10_000_000, d.gym.passMin, true);
  out.gym.passMax = Math.max(out.gym.passMin, num(g.passMax, 100, 10_000_000, d.gym.passMax, true));
  out.gym.memberMin = num(g.memberMin, 0, 100_000_000, d.gym.memberMin, true);
  out.gym.venueMax = num(g.venueMax, 0, 10_000_000, d.gym.venueMax, true);
  out.gym.venueMonthMax = num(g.venueMonthMax, 0, 10_000_000, d.gym.venueMonthMax, true);
  const m = obj(r.monthly), ms = obj(m.standard);
  out.monthly.on = typeof m.on === "boolean" ? m.on : d.monthly.on;
  out.monthly.min = num(m.min, 100, 100_000_000, d.monthly.min, true);
  out.monthly.max = Math.max(out.monthly.min, num(m.max, 100, 100_000_000, d.monthly.max, true));
  for (const k of PRICING_RANKS) out.monthly.standard[k] = num(ms[k], 100, 100_000_000, d.monthly.standard[k], true);
  const mm = obj(m.maxMonths);
  for (const k of PRICING_RANKS) out.monthly.maxMonths[k] = num(mm[k], 1, MONTHLY_MAX_MONTHS, d.monthly.maxMonths[k], true);
  if (Array.isArray(m.plans)) {
    const plans = parsePlans(m.plans);
    out.monthly.plans = plans.length ? plans : d.monthly.plans;
  }
  // a scheduled change: kept only if it is complete enough to read (missing parts = the current values)
  const n = obj(r.next);
  if (typeof n.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(n.from)) {
    const next: FeeSet & { from: string } = { from: n.from, fee: structuredClone(out.fee), hold: structuredClone(out.hold), gymFeePct: out.gym.feePct, gymHoldDays: out.gym.holdDays };
    for (const ch of ["online", "onsite"] as Channel[]) {
      const fee = obj(obj(n.fee)[ch]), hold = obj(obj(n.hold)[ch]);
      for (const k of PRICING_RANKS) {
        next.fee[ch][k] = num(fee[k], 0, 50, out.fee[ch][k]);
        next.hold[ch][k] = num(hold[k], 0, 30, out.hold[ch][k], true);
      }
    }
    next.gymFeePct = num(n.gymFeePct, 0, 50, out.gym.feePct);
    next.gymHoldDays = num(n.gymHoldDays, 0, 30, out.gym.holdDays, true);
    out.next = next;
  }
  return out;
}

/**
 * Packs as stored or sent from the form: whole sessions 1–100, % off 0–50, 1–730 days, one per size, smallest first,
 * at most MAX_PACK_OPTIONS. The trial (1 session, no % off) is always there; a bigger pack never gets less off.
 */
export function parsePacks(raw: unknown[]): PackOption[] {
  const seen = new Set<number>();
  const out: PackOption[] = [];
  for (const x of raw) {
    const o = obj(x);
    const sessions = num(o.sessions, 1, PACK_MAX_SESSIONS, NaN, true), off = num(o.off, 0, 50, NaN), days = num(o.days, 1, 730, NaN, true);
    if ([sessions, off, days].some(Number.isNaN) || seen.has(sessions)) continue;
    seen.add(sessions);
    out.push({ sessions, off: sessions === 1 ? 0 : off, days });
  }
  if (!seen.has(1)) out.push({ ...DEFAULT_PACKS[0] });
  out.sort((a, b) => a.sessions - b.sessions);
  for (let i = 1; i < out.length; i++) out[i].off = Math.max(out[i].off, out[i - 1].off);
  return out.slice(0, MAX_PACK_OPTIONS);
}
/** a config saved before the pack list (README 6.36): 10 and 20 sessions from pack10/pack20, then the new sizes */
function legacyPacks(s: Record<string, unknown>): PackOption[] {
  const d = DEFAULT_PACKS;
  return parsePacks([
    { sessions: 1, off: 0, days: num(s.valid1, 1, 730, d[0].days, true) },
    { sessions: 10, off: num(s.pack10, 0, 50, d[1].off), days: num(s.valid10, 1, 730, d[1].days, true) },
    { sessions: 20, off: num(s.pack20, 0, 50, d[2].off), days: num(s.valid20, 1, 730, d[2].days, true) },
    ...d.slice(3),
  ]);
}
export const packSizes = (cfg: PricingCfg) => cfg.session.packs.map((p) => p.sessions);

/** plans as stored or sent from the form: whole months 1–12, % off 0–50, one plan per length, shortest first */
export function parsePlans(raw: unknown[]): MonthlyPlan[] {
  const seen = new Set<number>();
  const out: MonthlyPlan[] = [];
  for (const x of raw) {
    const o = obj(x);
    const months = num(o.months, 1, MONTHLY_MAX_MONTHS, NaN, true), off = num(o.off, 0, 50, NaN);
    if (Number.isNaN(months) || Number.isNaN(off) || seen.has(months)) continue;
    seen.add(months);
    out.push({ months, off });
  }
  return out.sort((a, b) => a.months - b.months).slice(0, MONTHLY_MAX_PLANS);
}

/** the config as it applies on `today` (YYYY-MM-DD, Bangkok): a scheduled change whose day has come is folded in */
export function effectivePricing(cfg: PricingCfg, today: string): PricingCfg {
  const n = cfg.next;
  if (!n || n.from > today) return cfg;
  return { ...cfg, fee: n.fee, hold: n.hold, gym: { ...cfg.gym, feePct: n.gymFeePct, holdDays: n.gymHoldDays }, next: null };
}

/** a dated change not in force yet, as the rank table it will give (for notices to trainers) */
export function upcomingTable(cfg: PricingCfg, ch: Channel = "online") {
  return cfg.next ? { from: cfg.next.from, table: rankTable(effectivePricing(cfg, cfg.next.from), ch) } : null;
}

/** the fee set as it stands in a config */
export const feeSetOf = (cfg: PricingCfg): FeeSet => ({ fee: cfg.fee, hold: cfg.hold, gymFeePct: cfg.gym.feePct, gymHoldDays: cfg.gym.holdDays });

const RANK_NAME: Record<Rank, string> = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum" };
export const CHANNEL_NAME: Record<Channel, string> = { online: "ออนไลน์", onsite: "ที่ยิม" };
const label = (ch: Channel, k: Rank) => `${CHANNEL_NAME[ch]} ${RANK_NAME[k]}`;

/** each fee or hold that goes up from `a` to `b` (what needs the notice period), as readable lines */
export function rises(a: FeeSet, b: FeeSet): string[] {
  const out: string[] = [];
  for (const ch of ["online", "onsite"] as Channel[])
    for (const k of PRICING_RANKS) {
      if (b.fee[ch][k] > a.fee[ch][k]) out.push(`ค่าธรรมเนียม ${label(ch, k)} ${a.fee[ch][k]}% → ${b.fee[ch][k]}%`);
      if (b.hold[ch][k] > a.hold[ch][k]) out.push(`วันรอถอน ${label(ch, k)} ${a.hold[ch][k]} → ${b.hold[ch][k]} วัน`);
    }
  if (b.gymFeePct > a.gymFeePct) out.push(`ค่าธรรมเนียมยิม ${a.gymFeePct}% → ${b.gymFeePct}%`);
  if (b.gymHoldDays > a.gymHoldDays) out.push(`วันรอถอนของยิม ${a.gymHoldDays} → ${b.gymHoldDays} วัน`);
  return out;
}
export const sameFees = (a: FeeSet, b: FeeSet) => JSON.stringify(a) === JSON.stringify(b);

/** the fee and hold for one rank and channel, as rank.ts uses them */
export const rankTable = (cfg: PricingCfg, ch: Channel = "online"): Record<Rank, { feePct: number; holdDays: number }> =>
  Object.fromEntries(PRICING_RANKS.map((k) => [k, { feePct: cfg.fee[ch][k], holdDays: cfg.hold[ch][k] }])) as Record<Rank, { feePct: number; holdDays: number }>;

/** the price a trainer at this rank may charge: the standard price below `ownFrom`, their own from there up */
export function sessionPrice(cfg: PricingCfg, rank: Rank, own: { rate: number; trial: number } | null, special: { rate: number; trial: number } | null = null) {
  if (special) return { ...special, source: "admin" as const };
  if (mayOwnPrice(cfg, rank) && own) return { ...own, source: "own" as const };
  return { ...cfg.session.standard[rank], source: "standard" as const };
}
/** may this trainer set their own price (from the admin's `ownFrom` rank up)? */
export const mayOwnPrice = (cfg: PricingCfg, rank: Rank) =>
  cfg.session.ownFrom !== "none" && PRICING_RANKS.indexOf(rank) >= PRICING_RANKS.indexOf(cfg.session.ownFrom);

/** may a trainer of this rank sell this pack or plan? (README 6.35) */
export const planAllowed = (cfg: PricingCfg, rank: Rank, p: { kind: "pack"; sessions: number } | { kind: "monthly"; months: number }) =>
  p.kind === "monthly" ? p.months <= cfg.monthly.maxMonths[rank] : p.sessions <= cfg.session.maxPack[rank];
export const PLAN_TOO_BIG = "ระดับของเทรนเนอร์คนนี้ยังขายแพ็กขนาดนี้ไม่ได้ เลือกแพ็กที่เล็กลง";
/** the hold on a pack's money: the rank's, but never shorter than the days a client may still change their mind */
export const packHold = (cfg: PricingCfg, rankHold: number) => Math.max(rankHold, cfg.session.coolingOffDays);

/** how long a pack by the session can be used, in days from the day it is paid */
export function packValidDays(cfg: PricingCfg, sessions: number) {
  const ps = cfg.session.packs;
  // a size no longer on sale (an old offer): the days of the nearest smaller pack
  return (ps.find((p) => p.sessions === sessions) ?? [...ps].reverse().find((p) => p.sessions <= sessions) ?? ps[0]).days;
}
/** the % off for a pack of n sessions (0 for a size not on sale) */
export const packOffOf = (cfg: PricingCfg, n: number) => cfg.session.packs.find((p) => p.sessions === n)?.off ?? 0;

/** a trainer's monthly price (เหมารายเดือน): the admin's special one, their own from `ownFrom` up, else their rank's standard */
export function monthlyPrice(cfg: PricingCfg, rank: Rank, own: number | null, special: number | null = null) {
  if (special) return { perMonth: special, source: "admin" as const };
  if (own && mayOwnPrice(cfg, rank)) return { perMonth: own, source: "own" as const };
  return { perMonth: cfg.monthly.standard[rank], source: "standard" as const };
}
/** a plan's price: the monthly price × months less the plan's % off, to the baht */
export const planPrice = (perMonth: number, plan: MonthlyPlan) => Math.round((perMonth * plan.months * (100 - plan.off)) / 100 / 100) * 100;
/** a trainer's own monthly price, checked against the admin's range */
export function checkOwnMonthly(cfg: PricingCfg, perMonth: number): string | null {
  const m = cfg.monthly;
  return Number.isInteger(perMonth) && perMonth >= m.min && perMonth <= m.max ? null : `ราคาเหมาเดือน ฿${(m.min / 100).toLocaleString("th-TH")}–฿${(m.max / 100).toLocaleString("th-TH")} ต่อเดือน`;
}

// ---------------------------------------------------------------- a trainer asks for a higher price (README 6.30)
export const MAX_PRICE_FILES = 5;
/** `monthly`: the price a month for เหมารายเดือน (optional; README 6.34) */
/**
 * `monthly`: the price a month for เหมารายเดือน (README 6.34); `plans`: a price for each pack ("p10", "m3"…, README 6.37);
 * `fields`: what the trainer actually asked for (rate/trial are always sent, as they are now when not asked)
 */
export interface PriceAsk {
  rate: number; trial: number; monthly?: number | null; plans?: Record<string, number>; fields?: string[];
  reason: string; link?: string | null; files: { name: string; path: string }[];
}
/** the floor is the standard price of the trainer's rank (ราคากลาง); the cap is the most the admin allows */
export const priceFloor = (cfg: PricingCfg, rank: Rank) => ({
  rate: cfg.session.standard[rank].rate, trial: cfg.session.standard[rank].trial, max: cfg.session.rateMax,
  monthly: cfg.monthly.standard[rank], monthlyMax: cfg.monthly.max,
});
const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;
/**
 * null when the request can go to the admin, else what to tell the trainer. `current` is what clients pay now;
 * `rankLabel` names the rank for the message. Checked again when the admin approves (the floor may have moved).
 */
export function priceAskError(cfg: PricingCfg, rank: Rank, rankLabel: string, current: { rate: number; trial: number; monthly?: number }, a: PriceAsk): string | null {
  const f = priceFloor(cfg, rank);
  if (!Number.isInteger(a.rate) || !Number.isInteger(a.trial) || a.rate <= 0 || a.trial <= 0) return "ใส่ราคาเป็นตัวเลข";
  if (a.rate < f.rate) return `ต่ำกว่าราคากลางระดับ ${rankLabel} (${baht(f.rate)}/ครั้ง) ไม่ได้`;
  if (a.trial < f.trial) return `ราคาทดลองต่ำกว่าราคากลาง (${baht(f.trial)}) ไม่ได้`;
  if (a.trial > a.rate) return "ราคาทดลองต้องไม่เกินราคาต่อครั้ง";
  if (a.rate > f.max) return `สูงสุด ${baht(f.max)} ต่อครั้ง`;
  if (a.monthly != null) {
    if (!Number.isInteger(a.monthly) || a.monthly <= 0) return "ใส่ราคาเหมาเดือนเป็นตัวเลข";
    if (a.monthly < f.monthly) return `ราคาเหมาเดือนต่ำกว่าราคากลางระดับ ${rankLabel} (${baht(f.monthly)}/เดือน) ไม่ได้`;
    if (a.monthly > f.monthlyMax) return `ราคาเหมาเดือนสูงสุด ${baht(f.monthlyMax)} ต่อเดือน`;
  }
  const sameMonthly = a.monthly == null || a.monthly === current.monthly;
  if (a.rate === current.rate && a.trial === current.trial && sameMonthly) return "ราคาเท่าที่ใช้อยู่";
  return proofError(a);
}
/** the reason and the proof every price request carries (ที่ยิม and online) */
export function proofError(a: Pick<PriceAsk, "reason" | "link" | "files">): string | null {
  if (a.reason.trim().length < 10) return "บอกเหตุผลให้แอดมิน (อย่างน้อย 10 ตัวอักษร)";
  if (a.reason.trim().length > 500) return "เหตุผลยาวเกิน 500 ตัวอักษร";
  if (a.link && !/^https?:\/\/\S+$/i.test(a.link.trim())) return "ลิงก์ต้องขึ้นต้นด้วย https://";
  if (!a.files.length && !a.link?.trim()) return "แนบหลักฐานอย่างน้อย 1 อย่าง (ไฟล์หรือลิงก์)";
  if (a.files.length > MAX_PRICE_FILES) return `แนบได้ไม่เกิน ${MAX_PRICE_FILES} ไฟล์`;
  return null;
}
/** may still be approved: not below today's standard price for the trainer's rank */
export const priceAskStillOk = (cfg: PricingCfg, rank: Rank, a: Pick<PriceAsk, "rate" | "trial" | "monthly" | "plans" | "fields">) => {
  const f = priceFloor(cfg, rank);
  // only what was asked is checked again (a request for one pack isn't held back by today's session price)
  const asked = (k: string) => !a.fields || a.fields.includes(k);
  if (asked("rate") && !(a.rate >= f.rate && a.rate <= f.max)) return false;
  if (asked("trial") && !(a.trial >= f.trial)) return false;
  if ((asked("rate") || asked("trial")) && a.trial > a.rate) return false;
  if (a.monthly != null && !(a.monthly >= f.monthly && a.monthly <= f.monthlyMax)) return false;
  return Object.entries(a.plans ?? {}).every(([k, v]) => planKeyOk(k) && v >= onsiteFloor(cfg, rank, k) && v <= onsiteCap(cfg, k));
};

// ---------------------------------------------------------------- one price per pack (README 6.37)
/** a pack's key: "p10" = 10 sessions, "m3" = a 3-month plan ("rate" and "trial" are the session prices) */
export const PLAN_KEY = /^(p([2-9]|[1-9][0-9]|100)|m([1-9]|1[0-2]))$/;
export const planKeyOk = (k: string) => PLAN_KEY.test(k);
const sizeOf = (k: string) => Number(k.slice(1));
const monthlyPlanOf = (cfg: PricingCfg, months: number): MonthlyPlan => cfg.monthly.plans.find((x) => x.months === months) ?? { months, off: 0 };
/** the standard price (ราคากลาง) of one row for this rank: the floor of a request */
export function onsiteFloor(cfg: PricingCfg, rank: Rank, key: string): number {
  const std = cfg.session.standard[rank];
  if (key === "rate") return std.rate;
  if (key === "trial") return std.trial;
  if (key.startsWith("p")) return packPrice(std.rate, std.trial, sizeOf(key), cfg);
  return planPrice(cfg.monthly.standard[rank], monthlyPlanOf(cfg, sizeOf(key)));
}
/** the least a trainer who sets their own price may charge for one row (the admin's range) */
export function ownFloor(cfg: PricingCfg, key: string): number {
  if (key === "rate") return cfg.session.rateMin;
  if (key === "trial") return Math.max(cfg.session.trialMin, 100);
  if (key.startsWith("p")) return packPrice(cfg.session.rateMin, 0, sizeOf(key), cfg);
  return planPrice(cfg.monthly.min, monthlyPlanOf(cfg, sizeOf(key)));
}
/** the most for one row */
export function onsiteCap(cfg: PricingCfg, key: string): number {
  if (key === "rate" || key === "trial") return cfg.session.rateMax;
  if (key.startsWith("p")) return cfg.session.rateMax * sizeOf(key);
  return cfg.monthly.max * sizeOf(key);
}

/** n sessions: the trial price for one, the rate less the admin's % off for that pack, to the baht */
export const packPrice = (rate: number, trial: number, n: number, cfg: PricingCfg) =>
  n === 1 ? trial : Math.round((rate * n * (1 - packOffOf(cfg, n) / 100)) / 100) * 100;

// ---------------------------------------------------------------- saving a fee change from /admin/pricing
export type FeePart = Channel | "gym";
/** what one form on the pricing page sends: a channel's fee and hold per rank, or the gym fee and hold */
export type FeeEdit = { fee: Record<Rank, number>; hold: Record<Rank, number> } | { gymFeePct: number; gymHoldDays: number };

function withPart(s: FeeSet, part: FeePart, e: FeeEdit): FeeSet {
  const out: FeeSet = structuredClone({ fee: s.fee, hold: s.hold, gymFeePct: s.gymFeePct, gymHoldDays: s.gymHoldDays });
  if (part === "gym" && "gymFeePct" in e) Object.assign(out, { gymFeePct: e.gymFeePct, gymHoldDays: e.gymHoldDays });
  else if (part !== "gym" && "fee" in e) Object.assign(out, { fee: { ...out.fee, [part]: { ...e.fee } }, hold: { ...out.hold, [part]: { ...e.hold } } });
  return out;
}
const withFees = (cfg: PricingCfg, s: FeeSet): PricingCfg => ({ ...cfg, fee: s.fee, hold: s.hold, gym: { ...cfg.gym, feePct: s.gymFeePct, holdDays: s.gymHoldDays } });

/**
 * Apply one fee form to the config in force today (`cfg` = effectivePricing(raw, today)).
 *  - not live yet (nobody pays on that channel): changes now, whatever the date
 *  - live, from today: cuts only (a rise needs the notice period); a pending change keeps its other parts
 *  - live, a later date: becomes the pending change; a rise must start NOTICE_DAYS or more after today
 */
export function applyFeeEdit(cfg: PricingCfg, part: FeePart, e: FeeEdit, from: string, today: string, live: boolean):
  { cfg: PricingCfg; when: "now" | "later" | "same" } | { error: string } {
  const now = feeSetOf(cfg);
  const earliest = addDays(today, NOTICE_DAYS);
  if (!live || from <= today) {
    const target = withPart(now, part, e);
    const up = live ? rises(now, target) : [];
    if (up.length) return { error: `ค่าที่ขึ้นต้องแจ้งเทรนเนอร์ล่วงหน้า ${NOTICE_DAYS} วันตามสัญญา: ${up.join(", ")} เลือกวันที่มีผลตั้งแต่ ${earliest} เป็นต้นไป` };
    let next = cfg.next ? { ...withPart(cfg.next, part, e), from: cfg.next.from } : null;
    if (next && sameFees(feeSetOf(withFees(cfg, next)), target)) next = null;
    return { cfg: { ...withFees(cfg, target), next }, when: sameFees(now, target) ? "same" : "now" };
  }
  const target = withPart(cfg.next ?? now, part, e);
  if (sameFees(now, target)) return { cfg: { ...cfg, next: null }, when: "same" };
  const up = rises(now, target);
  if (up.length && from < earliest) return { error: `ค่าที่ขึ้นต้องแจ้งเทรนเนอร์ล่วงหน้า ${NOTICE_DAYS} วันตามสัญญา: ${up.join(", ")} เลือกวันที่มีผลตั้งแต่ ${earliest} เป็นต้นไป` };
  return { cfg: { ...cfg, next: { ...target, from } }, when: "later" };
}

/** the stored form of a config: what /admin/pricing writes to platform_pricing.config */
export const toStored = (cfg: PricingCfg) => JSON.parse(JSON.stringify(cfg)) as Record<string, unknown>;

/** which values differ between two configs, for the audit log: { "fee.online.silver": [17, 15], … } */
export function pricingDiff(a: PricingCfg, b: PricingCfg): Record<string, [unknown, unknown]> {
  const flat = (v: unknown, path: string, out: Record<string, unknown>) => {
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) flat(x, path ? `${path}.${k}` : k, out);
    else out[path] = v;
    return out;
  };
  const fa = flat(a, "", {}), fb = flat(b, "", {});
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) if (JSON.stringify(fa[k] ?? null) !== JSON.stringify(fb[k] ?? null)) out[k] = [fa[k] ?? null, fb[k] ?? null];
  return out;
}
