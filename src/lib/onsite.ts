/**
 * เทรนเนอร์ที่ยิม (onsite): the rules shared by the server, the pages and the tests (no database code; browser-safe).
 *
 *  - where/when    a trainer picks gyms from the admin's list and sets weekly hours at each (no clash between gyms)
 *  - prices        lib/pricing.ts sessionPrice(): the admin's special price, else the trainer's own from Gold up,
 *                  else the standard price for their rank (ราคากลาง). A trial (1 session) once per client and trainer,
 *                  never free.
 *  - where         at a gym (the gym's entry fee per session on top, for the gym) or at the client's place within
 *                  the trainer's radius (เทรนนอกยิม: a travel fee per session on top, for the trainer, no platform fee)
 *  - packs         1 (trial) / 10 / 20 sessions, paid in the app; the gym's entry fee per session is added on top and
 *                  goes to the gym. Money is NOT held until sessions happen: the trainer's part follows the payout
 *                  hold of their rank (ที่ยิม table on /admin/pricing), the gym's part the gym hold. The sizes, their %
 *                  off and the days each can be used come from the admin's list (session.packs, README 6.36).
 *  - monthly       เหมารายเดือน (README 6.34), at a gym only: the admin's plans (1/3/6 months by default), as many days
 *                  as the client likes, one session a day, until the plan ends. Stored as a pack with kind "monthly"
 *                  and `sessions` = months, so the money adds up as for packs (the gym's part: its monthly entry fee
 *                  × months; a gym that charges per session must set one before monthly plans sell there).
 *  - sessions      60 minutes; cancel free until 12 h before; the client checks in by scanning the trainer's QR;
 *                  20 minutes after the start either side can report the other absent; the other side may dispute
 *                  within 24 h (the admin decides).
 * Times: weekly hours are Bangkok wall-clock minutes; sessions are timestamps.
 */
import { addDays, addMonths } from "@/lib/dates";
import { monthlyPrice, packPrice, packValidDays, planPrice, sessionPrice, type PricingCfg } from "@/lib/pricing";
import type { Rank } from "@/lib/rank";

export const SESSION_MIN = 60;
export const CANCEL_FREE_H = 12;
export const ABSENT_AFTER_MIN = 20;
export const DISPUTE_H = 24;
export const BOOK_AHEAD_MIN = 60;
export const BOOK_WINDOW_DAYS = 21;
export const CHECKIN_EARLY_MIN = 30;
export const CHECKIN_LATE_MIN = 60;
export const CHECKIN_CODE_MIN = 10;
export const OFFER_DAYS = 7;
/** sessions in a pack: one of the admin's sizes (session.packs); kept as a name for what a pack holds */
export type PackSize = number;
export type PackKind = "trial" | "pack" | "monthly";

/** what a client buys: a pack of 1/10/20 sessions, or a monthly plan of n months (gym only) */
export type Plan = { kind: "pack"; sessions: PackSize } | { kind: "monthly"; months: number };
/** the form value of a plan: "10" for 10 sessions, "m3" for 3 months */
export const planValue = (p: Plan) => (p.kind === "monthly" ? `m${p.months}` : String(p.sessions));
/** a plan from a form value; null if it isn't one on sale (`sizes`: the admin's pack sizes, `months`: plan lengths) */
export function planFromValue(v: unknown, sizes: number[], months: number[]): Plan | null {
  const raw = String(v ?? "").trim();
  const m = /^m(\d{1,2})$/.exec(raw);
  if (m) return months.includes(Number(m[1])) ? { kind: "monthly", months: Number(m[1]) } : null;
  const n = /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  return sizes.includes(n) ? { kind: "pack", sessions: n } : null;
}
/** a plan as a row stores it (offers and packs: kind + sessions, months in `sessions` for monthly) */
export const planOfRow = (r: { kind?: string | null; sessions: number }): Plan =>
  r.kind === "monthly" ? { kind: "monthly", months: r.sessions } : { kind: "pack", sessions: r.sessions };
/** what to call a pack or an offer */
export function packLabel(k: { kind?: string | null; sessions: number }): string {
  if (k.kind === "monthly") return `เหมา ${k.sessions} เดือน`;
  if (k.kind === "trial") return "ทดลอง 1 ครั้ง";
  return k.sessions === 1 ? "1 ครั้ง" : `แพ็ก ${k.sessions} ครั้ง`;
}

export const DOW = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"] as const;

// ---------------------------------------------------------------- Bangkok time
const TZ = 7 * 3600_000;
/** the Bangkok date, minute of the day and weekday (1 = Monday … 7 = Sunday) of a moment */
export function bangkok(ts: number | string) {
  const t = (typeof ts === "string" ? Date.parse(ts) : ts) + TZ;
  const d = new Date(t);
  return { date: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: ((d.getUTCDay() + 6) % 7) + 1 };
}
/** the moment of a Bangkok date and minute of the day */
export const atBangkok = (date: string, minute: number) => Date.parse(`${date}T00:00:00Z`) - TZ + minute * 60_000;
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const toMinute = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
export const dowOfDate = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

// ---------------------------------------------------------------- weekly hours
/** gym_id null = hours for training at clients' places (เทรนนอกยิม) */
export interface Slot { gym_id: string | null; dow: number; start_min: number; end_min: number }

/** a gym's new weekly hours, checked against the trainer's hours at their other gyms; null = fine */
export function checkSlots(next: Omit<Slot, "gym_id">[], others: Slot[]): string | null {
  if (!next.length) return "เลือกอย่างน้อย 1 วัน";
  for (const s of next) {
    if (!(s.dow >= 1 && s.dow <= 7)) return "วันไม่ถูกต้อง";
    if (!(s.start_min >= 0 && s.end_min <= 1440 && s.start_min % 30 === 0 && s.end_min % 30 === 0)) return "เวลาต้องลงที่ :00 หรือ :30";
    if (s.end_min - s.start_min < SESSION_MIN) return `วัน${DOW[s.dow]}: ช่วงเวลาต้องยาวอย่างน้อย ${SESSION_MIN} นาที`;
  }
  for (let i = 0; i < next.length; i++)
    for (let j = i + 1; j < next.length; j++)
      if (next[i].dow === next[j].dow && next[i].start_min < next[j].end_min && next[j].start_min < next[i].end_min) return `วัน${DOW[next[i].dow]} มีช่วงเวลาซ้อนกัน`;
  const clash = next.find((s) => others.some((o) => o.dow === s.dow && s.start_min < o.end_min && o.start_min < s.end_min));
  return clash ? `วัน${DOW[clash.dow]} ซ้อนกับเวลาที่ยิมอื่น` : null;
}

/** open start times (on the hour) at a gym from `from` for `days` days, skipping busy hours and too-soon starts */
export function freeStarts(slots: Slot[], gymId: string | null, busy: number[], from: number, days = 7, now = Date.now()): number[] {
  const out: number[] = [];
  const first = bangkok(from).date;
  for (let i = 0; i < days; i++) {
    const date = addDays(first, i);
    const dow = dowOfDate(date);
    for (const s of slots.filter((x) => x.gym_id === gymId && x.dow === dow)) {
      for (let m = Math.ceil(s.start_min / 60) * 60; m + SESSION_MIN <= s.end_min; m += 60) {
        const t = atBangkok(date, m);
        if (t < now + BOOK_AHEAD_MIN * 60_000 || t < from) continue;
        if (busy.some((b) => Math.abs(b - t) < SESSION_MIN * 60_000)) continue;
        out.push(t);
      }
    }
  }
  return out.sort((a, b) => a - b);
}

/** is this start inside the trainer's hours at that gym? */
export function inHours(slots: Slot[], gymId: string | null, start: number) {
  const b = bangkok(start);
  return slots.some((s) => s.gym_id === gymId && s.dow === b.dow && s.start_min <= b.minute && b.minute + SESSION_MIN <= s.end_min);
}

// ---------------------------------------------------------------- prices
/** `sessions`: sessions in the pack, or months for a monthly plan; `perSession`: a session's price, or a month's */
export interface Quote { kind: PackKind; sessions: number; price: number; venue: number; travel: number; total: number; perSession: number; source: "admin" | "own" | "standard"; /** a monthly plan's % off */ planOff?: number;
  /** a monthly plan at a partner gym: the gym's membership for the months (README 6.39) */ member?: number }
/**
 * What a client pays for a pack (satang). `price` is the trainer's part (the platform fee comes off it);
 * `venue` = the gym's entry fee × sessions (the gym's part; 0 if the gym charges nothing or isn't a partner);
 * `travel` = the trainer's travel fee × sessions when training at the client's place (all the trainer's, no fee).
 */
export function quote(cfg: PricingCfg, rank: Rank, own: { rate: number; trial: number } | null, special: { rate: number; trial: number } | null, sessions: PackSize, trialUsed: boolean, venueFee: number, travelFee = 0,
  /** the trainer's price for this pack, when they have one (README 6.37: "p10" → satang) */ plans?: Map<string, number>): Quote {
  const p = sessionPrice(cfg, rank, own, special);
  const trial = sessions === 1 && !trialUsed;
  const price = trial ? p.trial : sessions === 1 ? p.rate : plans?.get(`p${sessions}`) ?? packPrice(p.rate, p.trial, sessions, cfg);
  const venue = venueFee * sessions, travel = travelFee * sessions;
  return { kind: trial ? "trial" : "pack", sessions, price, venue, travel, total: price + venue + travel, perSession: Math.round(price / sessions), source: p.source };
}
/**
 * A monthly plan (gym only): the trainer's monthly price × months less the plan's % off; at a partner gym the gym's
 * own membership for the months on top (memberFee, README 6.39: memberFor() in lib/gym; 0 for its members already,
 * or at a gym that doesn't sell in the app). null if the admin doesn't sell this length (or monthly plans are off).
 */
export function quoteMonthly(cfg: PricingCfg, rank: Rank, own: number | null, special: number | null, months: number, memberFee: number,
  /** the trainer's price for this plan, when they have one (README 6.37) */ override?: number | null): Quote | null {
  const plan = cfg.monthly.on ? cfg.monthly.plans.find((x) => x.months === months) : undefined;
  if (!plan) return null;
  const p = monthlyPrice(cfg, rank, own, special);
  const price = override ?? planPrice(p.perMonth, plan);
  return { kind: "monthly", sessions: months, price, venue: 0, travel: 0, member: memberFee, total: price + memberFee, perSession: Math.round(price / months), source: p.source, planOff: plan.off };
}

/** a trainer's own price, checked against the admin's range */
export function checkOwnPrice(cfg: PricingCfg, rate: number, trial: number): string | null {
  const s = cfg.session;
  if (!Number.isInteger(rate) || rate < s.rateMin || rate > s.rateMax) return `ราคาต่อครั้ง ฿${s.rateMin / 100}–฿${s.rateMax / 100}`;
  if (!Number.isInteger(trial) || trial < Math.max(s.trialMin, 100) || trial > rate) return `ราคาทดลอง ฿${Math.max(s.trialMin, 100) / 100}–ราคาต่อครั้ง (ไม่มีทดลองฟรี)`;
  return null;
}
/** the last day a pack can be used: the admin's days for packs, the end of the last month for monthly plans */
export const packExpiry = (cfg: PricingCfg, k: { kind?: string | null; sessions: number }, paidDate: string) =>
  k.kind === "monthly" ? addDays(addMonths(paidDate, k.sessions), -1) : addDays(paidDate, packValidDays(cfg, k.sessions) - 1);
/** how long it lasts, as the buyer is told before paying */
export const validText = (cfg: PricingCfg, k: { kind?: string | null; sessions: number }) =>
  k.kind === "monthly" ? `ใช้ได้ ${k.sessions} เดือนนับจากวันจ่าย เทรนได้ทุกวัน วันละ 1 ครั้ง` : `ใช้ภายใน ${packValidDays(cfg, k.sessions)} วันหลังจ่าย`;

// ---------------------------------------------------------------- sessions
export type SessionStatus = "booked" | "done" | "canceled" | "late_cancel" | "no_show_client" | "no_show_trainer";
/** statuses that use one of the pack's sessions (canceled in time and trainer no-shows give it back) */
export const USES_SESSION: SessionStatus[] = ["booked", "done", "late_cancel", "no_show_client"];
export const STATUS_LABEL: Record<SessionStatus, string> = {
  booked: "นัดแล้ว", done: "เทรนแล้ว", canceled: "ยกเลิก", late_cancel: "ยกเลิกช้า (นับครั้ง)", no_show_client: "ลูกค้าไม่มา (นับครั้ง)", no_show_trainer: "เทรนเนอร์ไม่มา (คืนครั้ง)",
};

export interface PackLike { kind?: string | null; sessions: number; refunded_sessions: number; status: string; expires_on: string | null }
/** sessions left; a monthly plan has no count (null) while it isn't refunded, 0 once it is */
export function sessionsLeft(k: PackLike, used: number): number {
  if (k.kind === "monthly") return k.refunded_sessions >= k.sessions ? 0 : Number.POSITIVE_INFINITY;
  return Math.max(0, k.sessions - k.refunded_sessions - used);
}
/** what's left, as a line on the pack: "เหลือ 7/10 ครั้ง" or "เหมาเดือน ไม่จำกัดครั้ง (วันละ 1)" */
export const leftText = (k: PackLike, used: number) =>
  k.kind === "monthly" ? (sessionsLeft(k, used) > 0 ? `เหมา ${k.sessions} เดือน · เทรนได้ทุกวัน วันละ 1 ครั้ง` : "คืนเงินแล้ว") : `เหลือ ${sessionsLeft(k, used)}/${k.sessions - k.refunded_sessions} ครั้ง`;
/** a monthly plan: days that already have a session (Bangkok dates), so the times on those days aren't offered */
export const bookedDays = (sessions: { starts_at: string; status: string }[]) =>
  new Set(sessions.filter((s) => (USES_SESSION as string[]).includes(s.status)).map((s) => bangkok(s.starts_at).date));

/** the start times to offer for one pack: none after it ends, and for a monthly plan none on a day it already has a session */
export function startsForPack(k: PackLike & { id: string }, starts: number[], sessions: { pack_id?: string | null; starts_at: string; status: string }[]): number[] {
  const days = k.kind === "monthly" ? bookedDays(sessions.filter((s) => s.pack_id === k.id)) : null;
  return starts.filter((t) => {
    const d = bangkok(t).date;
    return (!k.expires_on || d <= k.expires_on) && !days?.has(d);
  });
}

/** may this session be booked? (the server also checks the trainer's gym access and, atomically, overlaps and what's left) */
export function bookingError(k: PackLike, used: number, start: number, now: number, inTrainerHours: boolean, daysBooked?: Set<string>): string | null {
  if (k.status !== "paid") return "แพ็กนี้ยังไม่ได้ชำระเงินหรือปิดแล้ว";
  if (sessionsLeft(k, used) <= 0) return k.kind === "monthly" ? "แพ็กนี้คืนเงินแล้ว" : "ใช้ครบทุกครั้งแล้ว";
  if (k.kind === "monthly" && daysBooked?.has(bangkok(start).date)) return "แพ็กเหมาเทรนได้วันละ 1 ครั้ง วันนั้นมีนัดแล้ว";
  if (start < now + BOOK_AHEAD_MIN * 60_000) return `จองล่วงหน้าอย่างน้อย ${BOOK_AHEAD_MIN} นาที`;
  if (start > now + BOOK_WINDOW_DAYS * 86_400_000) return `จองล่วงหน้าได้ไม่เกิน ${BOOK_WINDOW_DAYS} วัน`;
  if (k.expires_on && bangkok(start).date > k.expires_on) return "เลยวันหมดอายุของแพ็ก";
  if (!inTrainerHours) return "อยู่นอกเวลาสอนของเทรนเนอร์ที่ยิมนี้";
  return null;
}

/** what cancelling does: the trainer always gives the session back; a client gives it back only 12 h ahead */
export function cancelOutcome(by: "client" | "trainer", start: number, now: number): { status: "canceled" | "late_cancel"; late: boolean } {
  const late = start - now < CANCEL_FREE_H * 3600_000;
  return by === "trainer" ? { status: "canceled", late } : { status: late ? "late_cancel" : "canceled", late };
}
export const canCheckIn = (start: number, now: number) => now >= start - CHECKIN_EARLY_MIN * 60_000 && now <= start + CHECKIN_LATE_MIN * 60_000;
export const canReportAbsent = (start: number, now: number) => now >= start + ABSENT_AFTER_MIN * 60_000;
export const canDispute = (reportedAt: string | null, now: number) => !!reportedAt && now <= Date.parse(reportedAt) + DISPUTE_H * 3600_000;

// ---------------------------------------------------------------- money (mirrors the SQL in trainer_balance / gym_balance)
/** the trainer's (fee applies), travel (all the trainer's) and the gym's parts of a paid pack after refunds (satang) */
export function packParts(k: { price_satang: number; venue_fee_satang: number; travel_fee_satang?: number; sessions: number; refunded_sessions: number; subsidy_satang?: number; voucher_off_satang?: number }) {
  // the trainer's part: what the client paid + a festival's platform share + a partner's code (as the wallet counts it)
  const gross = k.price_satang + (k.subsidy_satang ?? 0) + (k.voucher_off_satang ?? 0);
  const trainer = gross - Math.round((gross * k.refunded_sessions) / k.sessions);
  const venue = k.venue_fee_satang * (k.sessions - k.refunded_sessions);
  const travel = (k.travel_fee_satang ?? 0) * (k.sessions - k.refunded_sessions);
  return { trainer, venue, travel };
}
/** months of a monthly plan that have started by `today` (the month it was paid in counts) */
export function monthsStarted(paidDate: string, months: number, today: string) {
  let n = 0;
  for (let m = 0; m < months; m++) if (addMonths(paidDate, m) <= today) n++;
  return n;
}
/** what can still be refunded: sessions not used or booked; for a monthly plan, months not started yet */
export function refundableLeft(k: { kind?: string | null; sessions: number; refunded_sessions: number; paid_at?: string | null }, used: number, today: string) {
  if (k.kind === "monthly") return Math.max(0, k.sessions - k.refunded_sessions - (k.paid_at ? monthsStarted(bangkok(k.paid_at).date, k.sessions, today) : k.sessions));
  return Math.max(0, k.sessions - k.refunded_sessions - used);
}
/** what a refund of `n` unused sessions (or months not started) gives back to the client */
export const refundAmount = (k: { price_satang: number; venue_fee_satang: number; travel_fee_satang?: number; sessions: number }, n: number) =>
  Math.round((k.price_satang * n) / k.sessions) + (k.venue_fee_satang + (k.travel_fee_satang ?? 0)) * n;

/** a mobile trainer's service: base point, radius and fee; null if they don't train outside gyms */
export interface MobileService { area: string | null; lat: number; lng: number; radiusKm: number; fee: number }
/** where a client wants to train is within the trainer's radius (metres from geo.ts) */
export const withinRadius = (metresAway: number, m: Pick<MobileService, "radiusKm">) => metresAway <= m.radiusKm * 1000;
