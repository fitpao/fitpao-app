/**
 * ตารางปรับราคา (README 6.37): every price a trainer has, one row per pack, sorted by pack — the online packages,
 * the session packs at the gym (one session, the trial, 10, 20, 30 …) and the monthly plans (1, 3, 6 months …).
 * The trainer types a new price in any row; rows that need the admin go out in one request per channel with one
 * proof, show "รออนุมัติ", and once approved are the one price the trainer's clients see. Safe in the browser.
 */
import type { Package } from "@/types/db";
import type { Rank } from "@/lib/rank";
import { coachPrice, onlineCap } from "@/lib/coach-prices";
import { monthlyPrice, onsiteCap, onsiteFloor, ownFloor, packPrice, packValidDays, planPrice, type PricingCfg } from "@/lib/pricing";

export type SheetGroup = "online" | "session" | "monthly";
/** where the price clients pay comes from */
export type SheetSource = "standard" | "approved" | "own";
export interface SheetRow {
  /** "o:<package id>" online · "rate" · "trial" · "p10" … · "m3" … */
  key: string;
  group: SheetGroup;
  label: string;
  note?: string;
  athlete?: boolean;
  /** the standard price (ราคากลาง) */ standard: number;
  /** what the trainer's clients pay now */ current: number;
  source: SheetSource;
  /** the least and the most a new price may be */ floor: number; cap: number;
  /** a price waiting for the admin */ pending?: number;
  /** changes here are saved at once (a rank that sets its own price), else they go to the admin */ ownNow?: boolean;
  /** not editable here, and why (a special price the admin set, for a rank that sets its own) */ locked?: string;
  /** ตัวช่วยคำนวณ: the row this one is figured from (1 session, 1 month), × factor; auto = follows it as it is typed */
  calc?: SheetCalc;
  /** no price of its own yet: it follows the session (or month) price, so the helper may fill it */
  follows?: boolean;
}
export interface SheetCalc { base: string; factor: number; hint: string; auto: boolean }

/** ตัวช่วยคำนวณ: the suggested price from the base row's price, to 10 baht, inside the row's range */
export function suggestFrom(row: Pick<SheetRow, "calc" | "floor" | "cap">, base: number): number | null {
  if (!row.calc || !(base > 0)) return null;
  return Math.min(row.cap, Math.max(row.floor, Math.round((base * row.calc.factor) / 1000) * 1000));
}

export const GROUP_LABEL: Record<SheetGroup, string> = {
  online: "เทรนออนไลน์ (แพ็กเกจรายเดือน)",
  session: "เทรนที่ยิม / นอกสถานที่ (แบบครั้ง)",
  monthly: "เหมารายเดือน (ที่ยิม)",
};
export const SOURCE_LABEL: Record<SheetSource, string> = { standard: "ราคากลาง", approved: "อนุมัติแล้ว", own: "ตั้งเอง" };

/** online packages: general ones first, then athlete, in the admin's order */
export function onlineRows(pkgs: Package[], coach: Map<string, number>, pending?: Map<string, number>): SheetRow[] {
  const rows: SheetRow[] = [...pkgs]
    .sort((a, b) => Number(a.tier === "athlete") - Number(b.tier === "athlete") || a.duration_months - b.duration_months || a.sort_order - b.sort_order)
    .map((p) => {
      const current = coachPrice(p, coach.get(p.id));
      return {
        key: `o:${p.id}`, group: "online" as const, label: p.name, note: `ราคาทั้งแพ็กเกจ ${p.duration_months} เดือน`, athlete: p.tier === "athlete",
        standard: p.price_satang, current, source: current > p.price_satang ? "approved" as const : "standard" as const,
        floor: p.price_satang, cap: onlineCap(p), pending: pending?.get(p.id), follows: current <= p.price_satang,
      };
    });
  // ตัวช่วยคำนวณ: longer packages from the shortest one of the same tier, with the same % off as the standard prices
  for (const tier of ["standard", "athlete"] as const) {
    const fam = pkgs.filter((p) => (p.tier ?? "standard") === tier).sort((a, b) => a.duration_months - b.duration_months);
    const b = fam[0];
    if (!b || b.price_satang <= 0) continue;
    for (const p of fam.slice(1)) {
      const r = rows.find((x) => x.key === `o:${p.id}`)!;
      const times = p.duration_months / b.duration_months;
      const off = Math.round((1 - p.price_satang / (b.price_satang * times)) * 100);
      r.calc = { base: `o:${b.id}`, factor: p.price_satang / b.price_satang, hint: `${b.duration_months === 1 ? "1 เดือน" : b.name} × ${times}${off > 0 ? ` ลด ${off}%` : ""} เท่าราคากลาง`, auto: true };
    }
  }
  return rows;
}

export interface OnsiteNow {
  /** the session price and the trial now (sessionPrice) */ rate: number; trial: number; rateSource: "admin" | "own" | "standard";
  /** the monthly price now (monthlyPrice) */ perMonth: number; monthSource: "admin" | "own" | "standard";
  /** the trainer's own pack prices and the approved ones: key → { price, source } */ plans: Map<string, { price: number; source: "admin" | "own" }>;
}

/** the pack prices clients pay (own prices only while the rank may set its own) */
export const effectivePlans = (plans: Map<string, { price: number; source: "admin" | "own" }>, mayOwn: boolean) =>
  new Map([...plans].filter(([, v]) => v.source === "admin" || mayOwn).map(([k, v]) => [k, v.price]));

/** what the trainer charges now at the gym, from the profile row, the pack prices and the admin's rules */
export function onsiteNow(cfg: PricingCfg, rank: Rank, p: { own_rate?: number | null; own_trial?: number | null; admin_rate?: number | null; admin_trial?: number | null; own_monthly?: number | null; admin_monthly?: number | null } | null,
  plans: Map<string, { price: number; source: "admin" | "own" }>, mayOwn: boolean): OnsiteNow {
  const own = p?.own_rate != null ? { rate: p.own_rate, trial: p.own_trial ?? p.own_rate } : null;
  const special = p?.admin_rate != null ? { rate: p.admin_rate, trial: p.admin_trial ?? p.admin_rate } : null;
  const s = (special ? { ...special, source: "admin" as const } : own && mayOwn ? { ...own, source: "own" as const } : { ...cfg.session.standard[rank], source: "standard" as const });
  const m = monthlyPrice(cfg, rank, p?.own_monthly ?? null, p?.admin_monthly ?? null);
  return { rate: s.rate, trial: s.trial, rateSource: s.source, perMonth: m.perMonth, monthSource: m.source, plans: new Map([...plans].filter(([, v]) => v.source === "admin" || mayOwn)) };
}

const src = (s: "admin" | "own" | "standard"): SheetSource => (s === "admin" ? "approved" : s);

/** the rows at the gym: one session, the trial, each pack the rank may sell, each monthly plan it may sell */
export function onsiteRows(cfg: PricingCfg, rank: Rank, now: OnsiteNow, mayOwn: boolean, pending?: Record<string, number>): SheetRow[] {
  const floor = (k: string) => (mayOwn ? ownFloor(cfg, k) : onsiteFloor(cfg, rank, k));
  const row = (key: string, group: SheetGroup, label: string, note: string | undefined, current: number, source: SheetSource): SheetRow => ({
    key, group, label, note, standard: onsiteFloor(cfg, rank, key), current, source, floor: floor(key), cap: onsiteCap(cfg, key), pending: pending?.[key], ownNow: mayOwn,
  });
  // a rank that sets its own price but has a special one from the admin: that one stays until the admin lifts it
  const locked = mayOwn && now.rateSource === "admin" ? "ราคาพิเศษที่แอดมินตั้งให้ ขอแอดมินถ้าจะเปลี่ยน" : undefined;
  const std = cfg.session.standard[rank];
  const rows: SheetRow[] = [
    { ...row("trial", "session", "ทดลองครั้งแรก (1 ครั้ง)", "ลูกค้าใหม่ซื้อได้ครั้งเดียว", now.trial, src(now.rateSource)), locked,
      calc: { base: "rate", factor: std.trial / std.rate, hint: `${Math.round((std.trial / std.rate) * 100)}% ของราคาต่อครั้ง เท่าราคากลาง`, auto: false } },
    { ...row("rate", "session", "1 ครั้ง (ราคาต่อครั้ง)", "ซื้อทีละครั้ง และเป็นฐานของแพ็กที่ไม่ได้ตั้งราคาเอง", now.rate, src(now.rateSource)), locked },
  ];
  for (const p of cfg.session.packs) {
    if (p.sessions < 2 || p.sessions > cfg.session.maxPack[rank]) continue;
    const key = `p${p.sessions}`, set = now.plans.get(key);
    rows.push({
      ...row(key, "session", `แพ็ก ${p.sessions} ครั้ง`, `ใช้ภายใน ${packValidDays(cfg, p.sessions)} วัน`, set?.price ?? packPrice(now.rate, now.trial, p.sessions, cfg), set ? src(set.source) : src(now.rateSource)),
      calc: { base: "rate", factor: (p.sessions * (100 - p.off)) / 100, hint: `1 ครั้ง × ${p.sessions}${p.off ? ` ลด ${p.off}%` : ""}`, auto: true }, follows: !set,
    });
  }
  if (cfg.monthly.on) {
    const plans = cfg.monthly.plans.filter((m) => m.months <= cfg.monthly.maxMonths[rank]);
    const b = plans[0];
    for (const m of plans) {
      const key = `m${m.months}`, set = now.plans.get(key);
      rows.push({
        ...row(key, "monthly", `เหมา ${m.months} เดือน`, "เทรนได้ทุกวันที่คุณสอน วันละ 1 ครั้ง", set?.price ?? planPrice(now.perMonth, m), set ? src(set.source) : src(now.monthSource)),
        follows: !set,
        ...(m === b ? {} : { calc: {
          base: `m${b.months}`, factor: (m.months * (100 - m.off)) / (b.months * (100 - b.off)),
          hint: b.months === 1 && !b.off ? `1 เดือน × ${m.months}${m.off ? ` ลด ${m.off}%` : ""}` : `ราคาต่อเดือนของเหมา ${b.months} เดือน × ${m.months}${m.off ? ` ลด ${m.off}%` : ""}`, auto: true,
        } }),
      });
    }
  }
  return rows;
}

const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;

/** "1,200" / "1200" (baht) → satang; "" → null; anything else → NaN */
export function bahtField(raw: unknown): number | null {
  const v = String(raw ?? "").replace(/[,\s฿]/g, "");
  if (!v) return null;
  return /^\d{1,7}$/.test(v) ? Number(v) * 100 : NaN;
}

/**
 * The rows whose new price differs from what clients pay now, and what is wrong with them (null = fine). A row
 * waiting for the admin comes back prefilled with the price asked, so it stays in the request sent next.
 */
export function sheetChanges(rows: SheetRow[], asked: Map<string, number | null>): { changes: { row: SheetRow; price: number }[]; error: string | null } {
  const changes: { row: SheetRow; price: number }[] = [];
  for (const row of rows) {
    const v = asked.get(row.key);
    if (row.locked || v == null || v === row.current) continue;
    if (!Number.isInteger(v) || v <= 0) return { changes, error: `${row.label}: ใส่ราคาเป็นตัวเลขบาท` };
    if (v < row.floor) return { changes, error: `${row.label}: ต่ำกว่า${row.ownNow ? "ที่แอดมินกำหนด" : "ราคากลาง"} (${baht(row.floor)}) ไม่ได้` };
    if (v > row.cap) return { changes, error: `${row.label}: สูงสุด ${baht(row.cap)}` };
    changes.push({ row, price: v });
  }
  const price = (k: string) => changes.find((c) => c.row.key === k)?.price ?? rows.find((r) => r.key === k)?.current;
  const rate = price("rate"), trial = price("trial");
  if (rate != null && trial != null && trial > rate && changes.some((c) => c.row.key === "rate" || c.row.key === "trial")) return { changes, error: "ราคาทดลองต้องไม่เกินราคาต่อครั้ง" };
  return { changes, error: null };
}

/** channels the trainer touched this time: a row whose price differs from the one asked (or from now, if none asked) */
export const touched = (rows: SheetRow[], asked: Map<string, number | null>) =>
  new Set(rows.filter((r) => { const v = asked.get(r.key); return !r.locked && v != null && v !== (r.pending ?? r.current); }).map((r) => (r.group === "online" ? "online" : "onsite")));

/** what the sheet's form action answers */
export type SheetResult = { ok: true; message: string } | { ok: false; error: string };
