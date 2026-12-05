/**
 * Trainer Membership V2 (README 6.68; pure, tested in trainer-v2.test.ts). PROPOSAL: the numbers come from the
 * database (trainer_saas_plan_versions, fee_policy_versions), seeded as drafts from POLICY-DRAFT.json; nothing here is
 * an approved price. Money in satang, rates in bps. The server is the only one that decides a plan, a seat or a fee.
 */
export type PlanKey = "free" | "coach" | "pro";
export type Term = "month" | "year";
export interface PlanVersion {
  id: string; plan_key: PlanKey; version: number; monthly_satang: number; annual_satang: number; roster_limit: number | null; connected_limit: number; storage_mb: number; status: "draft" | "approved" | "retired";
  /** launch price (README 6.71): ผู้ก่อตั้ง, the first N trainers, first purchase only; null = none */
  launch_annual_satang?: number | null; launch_monthly_satang?: number | null; launch_ends_on?: string | null; launch_limit?: number | null; launch_locked?: boolean;
  /** places used (filled by the page from saas_launch_used) */ launch_used?: number;
}
export interface Usage { plan: PlanKey; plan_version: number; plan_status: string; roster: { used: number; limit: number | null }; connected: { used: number; reserved: number; limit: number }; marketplace: number; storage_mb: number }
export type Classification = "byo" | "marketplace_trial" | "marketplace_first" | "marketplace_repeat" | "legacy" | "review";

export const PLAN_LABEL: Record<PlanKey, string> = { free: "FREE", coach: "COACH", pro: "PRO" };
export const PLAN_LINE: Record<PlanKey, string> = { free: "เริ่มต้นฟรี", coach: "แพ็กหลักสำหรับงานออนไลน์", pro: "เครื่องมือขยายธุรกิจ" };

/** the launch price a first-time buyer gets now for this term, or null (date passed, places gone, none set) */
export function launchPrice(p: PlanVersion, term: Term, today: string): number | null {
  const price = term === "year" ? p.launch_annual_satang : p.launch_monthly_satang;
  if (price == null || price <= 0) return null;
  if (p.launch_ends_on && p.launch_ends_on < today) return null;
  if (p.launch_limit != null && (p.launch_used ?? 0) >= p.launch_limit) return null;
  return Number(price);
}
export const CLASS_LABEL: Record<Classification, string> = {
  byo: "ลูกค้าของคุณ (0%)", marketplace_trial: "จากแพลตฟอร์ม: ทดลอง", marketplace_first: "จากแพลตฟอร์ม: แพ็กแรก", marketplace_repeat: "จากแพลตฟอร์ม: ต่อแพ็ก",
  legacy: "สัญญาเดิม (ค่าธรรมเนียมเดิม)", review: "รอแอดมินตรวจที่มา",
};

/** the fee as the database rounds it: half up to the satang */
export const feeOf = (baseSatang: number, bps: number) => Math.floor((baseSatang * bps + 5000) / 10000);
/** what the trainer keeps before payment fees and tax */
export const keeps = (baseSatang: number, bps: number) => baseSatang - feeOf(baseSatang, bps);
/** a year costs 10 months: the saving against paying monthly, and the monthly average */
export function annualDeal(p: Pick<PlanVersion, "monthly_satang" | "annual_satang">) {
  return { saving: Math.max(0, p.monthly_satang * 12 - p.annual_satang), perMonth: Math.round(p.annual_satang / 12) };
}
export const priceFor = (p: PlanVersion, term: Term) => (term === "year" ? p.annual_satang : p.monthly_satang);

/** how full a quota is: for bars and warnings (null limit = no package limit) */
export function quotaState(used: number, limit: number | null) {
  if (limit == null) return { pct: 0, label: `${used}`, full: false, near: false };
  const pct = limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  return { pct, label: `${used}/${limit}`, full: used >= limit, near: used >= limit * 0.8 && used < limit };
}

/** what would be over the limits after moving to another plan (the trainer then picks who stays) */
export function downgradePreview(u: Usage, to: Pick<PlanVersion, "roster_limit" | "connected_limit">) {
  const connectedNow = u.connected.used + u.connected.reserved;
  return {
    rosterOver: to.roster_limit == null ? 0 : Math.max(0, u.roster.used - to.roster_limit),
    connectedOver: Math.max(0, connectedNow - to.connected_limit),
  };
}

/** the database's quota error → words for the trainer */
export function seatError(message: string): string | null {
  const m = /quota_full:(roster|connected):(\d+)/.exec(message);
  if (m) return m[1] === "roster" ? `รายชื่อลูกค้าเต็มแล้ว (${m[2]} คนตามแพ็กของคุณ) อัปเกรดหรือเก็บเข้าคลังบางคนก่อน` : `ลูกค้าที่เชื่อมแอปเต็มแล้ว (${m[2]} คนตามแพ็กของคุณ) อัปเกรดหรือยกเลิกการเชื่อมบางคนก่อน`;
  if (/marketplace clients do not take BYO seats/.test(message)) return "ลูกค้าจากแพลตฟอร์มที่มีบริการชำระแล้วไม่ใช้ที่นั่งลูกค้าของคุณ";
  return null;
}
