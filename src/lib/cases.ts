/**
 * Case files for trainers (browser-safe labels and checks; tested in cases.test.ts). A case holds one complaint or
 * problem: what it is about, the timeline (notes, evidence, contact, actions — append-only) and how it ended.
 * Suspending a trainer always goes into a case, so a decision can be explained later.
 */
export type CaseCategory = "no_show" | "conduct" | "safety" | "off_app" | "fraud" | "quality" | "privacy" | "other";
export type CaseOutcome = "no_action" | "warning" | "suspended" | "banned" | "reinstated";
export type NoteKind = "note" | "evidence" | "contact" | "action";
export const CATEGORY: Record<CaseCategory, string> = {
  no_show: "ไม่มาตามนัด / ยกเลิกกระชั้นชิด", conduct: "พฤติกรรมไม่เหมาะสม", safety: "ความปลอดภัยของลูกค้า", off_app: "ชวนซื้อขายนอกแอป",
  fraud: "ทุจริต / เงิน", quality: "คุณภาพการโค้ช", privacy: "ข้อมูลส่วนตัวลูกค้า", other: "อื่นๆ",
};
export const OUTCOME: Record<CaseOutcome, string> = { no_action: "ไม่พบปัญหา / ไม่ดำเนินการ", warning: "ตักเตือน", suspended: "ระงับชั่วคราว", banned: "ระงับถาวร", reinstated: "กลับมาใช้งานได้" };
export const NOTE_KIND: Record<NoteKind, string> = { note: "บันทึก", evidence: "หลักฐาน", contact: "ติดต่อ", action: "การดำเนินการ" };

export function checkCase(c: { category: string; summary: string }): string | null {
  if (!(c.category in CATEGORY)) return "เลือกหมวดเรื่อง";
  const s = c.summary.trim();
  if (s.length < 5 || s.length > 1000) return "สรุปเรื่อง 5–1,000 ตัวอักษร";
  return null;
}
export function checkNote(n: { kind: string; body: string }): string | null {
  if (!(n.kind in NOTE_KIND)) return "เลือกชนิดบันทึก";
  const b = n.body.trim();
  if (b.length < 2 || b.length > 2000) return "บันทึก 2–2,000 ตัวอักษร";
  return null;
}
/** what an outcome means for the account: banned and suspended keep it suspended; the rest let it work */
export const outcomeSuspends = (o: CaseOutcome) => o === "suspended" || o === "banned";

/** the evidence the system already has about a trainer (shown on the case, counted over `days`) */
export interface CaseSignals { noShows: number; lateCancels: number; disputes: number; refundedSessions: number; lowReviews: number; hiddenReviews: number; avgStars: number | null; reviews: number }
export function signalLines(s: CaseSignals, days: number) {
  const out: { label: string; n: number | string; bad: boolean }[] = [
    { label: `ไม่มาตามนัด (${days} วัน)`, n: s.noShows, bad: s.noShows >= 2 },
    { label: `ยกเลิกกระชั้นชิด (${days} วัน)`, n: s.lateCancels, bad: s.lateCancels >= 2 },
    { label: "ข้อโต้แย้งที่ยังไม่ตัดสิน", n: s.disputes, bad: s.disputes > 0 },
    { label: `ครั้งที่คืนเงินลูกค้า (${days} วัน)`, n: s.refundedSessions, bad: s.refundedSessions >= 3 },
    { label: "รีวิว 1–2 ดาว", n: s.lowReviews, bad: s.lowReviews >= 2 },
    { label: "รีวิวที่ทีมงานซ่อน", n: s.hiddenReviews, bad: false },
    { label: "คะแนนเฉลี่ย", n: s.avgStars == null ? "-" : `${s.avgStars.toFixed(1)} (${s.reviews})`, bad: s.avgStars != null && s.reviews >= 3 && s.avgStars < 3 },
  ];
  return out;
}
