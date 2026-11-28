/**
 * Trainer reviews (pure, safe in the browser; tested in reviews.test.ts).
 *
 * Who may review: a client who had a session done with the trainer, or paid them for online coaching at least
 * REVIEW_WAIT_DAYS ago (the database checks the same in trainer_reviews_guard). One review per client per trainer; the
 * client edits it, the trainer replies once, the admin may hide one with a reason but never changes what it says.
 */
export const REVIEW_MAX = 500;
export const REPLY_MAX = 300;
export const REVIEW_WAIT_DAYS = 7;
/** below this many reviews the stars are shown as "new" rather than an average that one person decides */
export const REVIEW_MIN_AVG = 3;

export interface ReviewStats { avg: number; count: number; dist: [number, number, number, number, number] }

/** average (one decimal) and how many of each star, from 1★ to 5★ */
export function reviewStats(ratings: number[]): ReviewStats {
  const ok = ratings.filter((r) => Number.isInteger(r) && r >= 1 && r <= 5);
  const dist: ReviewStats["dist"] = [0, 0, 0, 0, 0];
  ok.forEach((r) => dist[r - 1]++);
  const avg = ok.length ? Math.round((ok.reduce((a, b) => a + b, 0) / ok.length) * 10) / 10 : 0;
  return { avg, count: ok.length, dist };
}

export const starsLabel = (s: Pick<ReviewStats, "avg" | "count">) =>
  s.count === 0 ? "ยังไม่มีรีวิว" : s.count < REVIEW_MIN_AVG ? `รีวิว ${s.count} รายการ (ยังน้อยเกินจะเฉลี่ย)` : `${s.avg.toFixed(1)} จาก 5 ดาว จาก ${s.count} รีวิว`;

/** how a reviewer is shown to others: first name and the first letter of the surname ("สมชาย ใ.") */
export function shortName(full: string | null | undefined) {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "ลูกค้า";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${Array.from(parts[1])[0]}.`;
}

// phone numbers and chat IDs don't belong in a public review (someone else's or your own)
const PHONE = /(?:\+?66|0)[\s-]?\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}/;
const CHAT_ID = /(line\s*(id)?|ไลน์|ไอดี)\s*[:：]?\s*@?[a-z0-9._-]{3,}/i;
export function contactInText(text: string) {
  return PHONE.test(text) || CHAT_ID.test(text);
}

/** a review as typed: stars 1–5, text optional up to 500 characters, no phone numbers or chat IDs */
export function checkReview(r: { rating: number; body: string }): string | null {
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) return "เลือกดาว 1–5 ดวง";
  const body = r.body.trim();
  if (body.length > REVIEW_MAX) return `รีวิวยาวได้ไม่เกิน ${REVIEW_MAX} ตัวอักษร`;
  if (contactInText(body)) return "ไม่ใส่เบอร์โทรหรือไอดีไลน์ในรีวิว (รีวิวแสดงให้ลูกค้าคนอื่นเห็น)";
  return null;
}
export function checkReply(text: string): string | null {
  const t = text.trim();
  if (!t) return "พิมพ์คำตอบก่อน";
  if (t.length > REPLY_MAX) return `ตอบได้ไม่เกิน ${REPLY_MAX} ตัวอักษร`;
  if (contactInText(t)) return "ไม่ใส่เบอร์โทรหรือไอดีไลน์ในคำตอบ";
  return null;
}

/** may this client review this trainer? (sessions done together, or online payments to the trainer) */
export function canReview(f: { doneSessions: number; onlinePaidAt: string[] }, now = Date.now()) {
  return f.doneSessions > 0 || f.onlinePaidAt.some((p) => Date.parse(p) <= now - REVIEW_WAIT_DAYS * 86_400_000);
}
