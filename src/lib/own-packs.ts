/**
 * "สมาชิกของฉัน" (README 6.71; pure, tested in own-packs.test.ts): packages a trainer sells outside the app to their
 * own clients. Dates are Bangkok calendar days (YYYY-MM-DD); money in satang.
 */
export interface OwnPack { id: string; status: "active" | "finished" | "canceled"; sessions: number | null; used: number; starts_on: string; expires_on: string | null }
export const SOON_DAYS = 7;
export const LOW_SESSIONS = 2;

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** where a package stands today: what's left, and whether to remind about renewing */
export function packState(k: OwnPack, today: string) {
  const left = k.sessions == null ? null : Math.max(0, k.sessions - k.used);
  const daysLeft = k.expires_on ? days(today, k.expires_on) : null;
  const expired = daysLeft != null && daysLeft < 0;
  const done = k.status === "finished" || (left != null && left === 0);
  const live = k.status === "active" && !expired && !done && k.starts_on <= today;
  const renewSoon = k.status === "active" && !expired && !done && ((left != null && left <= LOW_SESSIONS) || (daysLeft != null && daysLeft <= SOON_DAYS));
  const label = k.status === "canceled" ? "ยกเลิก" : done ? "ใช้ครบแล้ว" : expired ? "หมดอายุ" : k.starts_on > today ? "ยังไม่เริ่ม" : renewSoon ? "ใกล้หมด" : "ใช้งานอยู่";
  return { left, daysLeft, expired, done, live, renewSoon, label };
}

/** the expiry for a package of N months starting on a day (same day next month(s), the day before) */
export function expiryAfterMonths(start: string, months: number) {
  const [y, m, d] = start.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, d));
  if (t.getUTCDate() !== d) t.setUTCDate(0); // 31 Jan + 1 month → end of Feb
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/** a renewal starts the day after the old one ends (or today, if that has passed) */
export function renewalStart(old: Pick<OwnPack, "expires_on">, today: string) {
  if (!old.expires_on || old.expires_on < today) return today;
  const t = new Date(`${old.expires_on}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
