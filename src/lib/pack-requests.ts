/**
 * คำร้องของลูกค้าเรื่องแพ็กเทรนที่ยิม (README 6.35), browser-safe rules (the loaders and actions use them):
 *  - extend  ป่วย/บาดเจ็บ/เหตุอื่น: more days on a pack that still has something left, asked while it runs or up to
 *            EXTEND_LATE_DAYS after it ended; a doctor's note may go with it (medical-docs, the client's folder).
 *            The admin grants the days asked or fewer; the trainer is told the new end date only.
 *  - refund  changed mind: the whole amount back within the admin's cooling-off days after paying, if no session
 *            was used. Booked sessions are canceled when it is asked; the pack can't book while it waits.
 */
import { addDays } from "@/lib/dates";

export const EXTEND_MAX_DAYS = 90;
export const GRANT_MAX_DAYS = 180;
export const EXTEND_LATE_DAYS = 30;
export const MAX_REQUEST_FILES = 3;
export const EXTEND_REASONS = { sick: "ป่วย", injury: "บาดเจ็บ", other: "เหตุอื่น" } as const;
export type ExtendReason = keyof typeof EXTEND_REASONS;
export const REQUEST_STATUS = { pending: "รอแอดมิน", approved: "อนุมัติแล้ว", rejected: "ไม่อนุมัติ", withdrawn: "ยกเลิกคำร้อง" } as const;

export interface RequestPack { kind?: string | null; sessions: number; refunded_sessions: number; status: string; paid_at: string | null; expires_on: string | null }

/** may the client ask for more time? `left`: sessions not used or booked (a monthly plan: anything not refunded) */
export function extendError(k: RequestPack, left: number, today: string): string | null {
  if (k.status !== "paid") return "แพ็กนี้ขอขยายเวลาไม่ได้";
  if (k.refunded_sessions >= k.sessions) return "แพ็กนี้คืนเงินแล้ว";
  if (k.kind !== "monthly" && left <= 0) return "ใช้ครบทุกครั้งแล้ว";
  if (k.expires_on && addDays(k.expires_on, EXTEND_LATE_DAYS) < today) return `แพ็กหมดอายุเกิน ${EXTEND_LATE_DAYS} วันแล้ว ติดต่อผู้ดูแล`;
  return null;
}

/** until when a client who changed their mind can get it all back (null = not offered) */
export const refundUntil = (paidAt: string | null, coolingOffDays: number) =>
  paidAt && coolingOffDays > 0 ? new Date(Date.parse(paidAt) + coolingOffDays * 86_400_000).toISOString() : null;

/** may the client still change their mind? `taken`: sessions done, counted, or already started */
export function refundError(k: RequestPack, taken: number, now: number, coolingOffDays: number): string | null {
  if (k.status !== "paid" || k.refunded_sessions > 0) return "แพ็กนี้ขอคืนเงินไม่ได้";
  const until = refundUntil(k.paid_at, coolingOffDays);
  if (!until) return "ไม่มีการคืนเงินกรณีเปลี่ยนใจ";
  if (now > Date.parse(until)) return `เลย ${coolingOffDays} วันหลังจ่ายแล้ว ถ้าป่วยหรือบาดเจ็บ ขอขยายเวลาแทนได้`;
  if (taken > 0) return "เทรนไปแล้ว จึงคืนเงินกรณีเปลี่ยนใจไม่ได้ ถ้าป่วยหรือบาดเจ็บ ขอขยายเวลาแทนได้";
  return null;
}

export interface ExtendAsk { reason: string; days: number; note: string; files: { name: string; path: string }[] }
/** what the client typed: null = fine */
export function extendAskError(a: ExtendAsk, clientId: string): string | null {
  if (!(a.reason in EXTEND_REASONS)) return "เลือกเหตุผล";
  if (!Number.isInteger(a.days) || a.days < 1 || a.days > EXTEND_MAX_DAYS) return `ขอได้ 1–${EXTEND_MAX_DAYS} วัน`;
  if (a.note.trim().length < 5) return "เล่าสั้นๆ ให้แอดมินเข้าใจ (อย่างน้อย 5 ตัวอักษร)";
  if (a.note.length > 500) return "ข้อความยาวเกิน 500 ตัวอักษร";
  if (a.files.length > MAX_REQUEST_FILES) return `แนบได้ไม่เกิน ${MAX_REQUEST_FILES} ไฟล์`;
  if (a.files.some((f) => typeof f.path !== "string" || !f.path.startsWith(`${clientId}/`) || f.path.includes("..") || f.path.length > 200)) return "ไฟล์ไม่ถูกต้อง ลองแนบใหม่";
  return null;
}

/** the new last day: from the later of the old end and today */
export const extendedUntil = (expiresOn: string | null, today: string, days: number) =>
  addDays(!expiresOn || expiresOn < today ? today : expiresOn, days);
