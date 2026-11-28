"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { saveReview } from "@/actions/reviews";
import { REVIEW_MAX } from "@/lib/reviews";
import { SubmitButton } from "@/components/ui/submit-button";

const WORDS = ["", "ไม่พอใจ", "พอใช้", "ดี", "ดีมาก", "ยอดเยี่ยม"];

/** stars + a short text; the same form writes a new review or edits one's own */
export function ReviewForm({ trainerId, back, initial, compact = false }: { trainerId: string; back: string; initial?: { rating: number; body: string | null } | null; compact?: boolean }) {
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [body, setBody] = useState(initial?.body ?? "");
  const shown = hover || rating;
  return (
    <form action={saveReview} className="flex flex-col gap-3">
      <input type="hidden" name="trainer_id" value={trainerId} />
      <input type="hidden" name="back" value={back} />
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <legend className="sr-only">ให้คะแนน 1–5 ดาว</legend>
        <div className="flex" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer p-0.5" onMouseEnter={() => setHover(n)}>
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" required />
              <Star size={compact ? 26 : 30} strokeWidth={1.5} className={`rounded-sm peer-focus-visible:ring-2 peer-focus-visible:ring-brand ${n <= shown ? "fill-yellow text-yellow" : "fill-transparent text-muted"}`} aria-hidden />
              <span className="sr-only">{n} ดาว {WORDS[n]}</span>
            </label>
          ))}
        </div>
        <span className="text-sm text-muted" aria-live="polite">{shown ? WORDS[shown] : "แตะดาวเพื่อให้คะแนน"}</span>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        เล่าให้คนอื่นฟัง (ไม่ใส่ก็ได้)
        <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={REVIEW_MAX} rows={compact ? 2 : 3}
          placeholder="เช่น ตรงเวลา อธิบายท่าละเอียด ปรับโปรแกรมตามที่เราไหว"
          className="min-h-16 w-full rounded-md border border-line bg-surface px-3 py-2 text-[15px] font-normal placeholder:text-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none" />
        <span className="flex justify-between gap-2 text-xs font-normal text-muted">
          <span>แสดงชื่อแบบย่อ ไม่ใส่ข้อมูลสุขภาพ เบอร์โทร หรือไลน์ของใคร</span>
          <span className="num shrink-0">{body.length}/{REVIEW_MAX}</span>
        </span>
      </label>
      <div><SubmitButton disabled={!rating}>{initial ? "บันทึกการแก้ไข" : "ส่งรีวิว"}</SubmitButton></div>
    </form>
  );
}
