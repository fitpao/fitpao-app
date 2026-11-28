import type { ReactNode } from "react";
import { Star } from "lucide-react";
import { REVIEW_MIN_AVG, starsLabel, type ReviewStats } from "@/lib/reviews";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import type { ReviewRow } from "@/lib/review-data";

/** five stars filled to `value` (decorative: the number next to them carries the meaning) */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0" aria-hidden>
      <span className="flex text-line">{[0, 1, 2, 3, 4].map((i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)}</span>
      <span className="absolute inset-0 flex overflow-hidden text-yellow" style={{ width: `${Math.max(0, Math.min(5, value)) * 20}%` }}>
        {[0, 1, 2, 3, 4].map((i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} className="shrink-0" />)}
      </span>
    </span>
  );
}

/** ★ 4.8 (12 รีวิว) — or "ใหม่" while there are too few reviews to average */
export function RatingLine({ stats, className = "" }: { stats: Pick<ReviewStats, "avg" | "count">; className?: string }) {
  if (!stats.count) return <span className={`text-xs text-muted ${className}`}>ยังไม่มีรีวิว</span>;
  const few = stats.count < REVIEW_MIN_AVG;
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${className}`} aria-label={starsLabel(stats)}>
      <Stars value={few ? 0 : stats.avg} />
      {few ? <span className="text-xs text-muted">รีวิว {stats.count}</span> : <span className="num"><b className="font-semibold">{stats.avg.toFixed(1)}</b> <span className="text-muted">({stats.count})</span></span>}
    </span>
  );
}

/** the big number: average (once there are enough reviews), stars, how many */
export function ReviewSummary({ stats }: { stats: ReviewStats }) {
  const few = stats.count < REVIEW_MIN_AVG;
  return (
    <p className="flex flex-col items-start gap-1" aria-label={starsLabel(stats)}>
      <span className="num text-3xl font-semibold">{few ? "–" : stats.avg.toFixed(1)}</span>
      <Stars value={few ? 0 : stats.avg} size={16} />
      <span className="text-xs text-muted">{few ? `รีวิว ${stats.count} รายการ ยังน้อยเกินจะเฉลี่ย` : `จาก ${stats.count} รีวิว`}</span>
    </p>
  );
}

/** the bars 5★ … 1★ */
export function RatingBars({ stats }: { stats: ReviewStats }) {
  return (
    <div className="flex flex-col gap-1">
      {[5, 4, 3, 2, 1].map((n) => {
        const c = stats.dist[n - 1];
        return (
          <div key={n} className="flex items-center gap-2 text-xs">
            <span className="num w-6 text-muted">{n}★</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className="block h-full bg-yellow" style={{ width: `${stats.count ? (c / stats.count) * 100 : 0}%` }} /></span>
            <span className="num w-6 text-right text-muted">{c}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ReviewItem({ r, trainerName, children, className = "" }: { r: ReviewRow; trainerName?: string; children?: ReactNode; className?: string }) {
  return (
    <li className={`flex flex-col gap-1.5 border-b border-line px-4 py-3 last:border-b-0 ${className}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Stars value={r.rating} />
        <span className="sr-only">{r.rating} จาก 5 ดาว</span>
        <span className="text-sm font-medium">{r.who}</span>
        <span className="text-xs text-muted">{formatThaiDate(toLocalISODate(r.created_at), "short")}{r.updated_at.slice(0, 16) !== r.created_at.slice(0, 16) ? " · แก้ไขแล้ว" : ""}</span>
      </div>
      {r.body && <p className="text-[15px] break-words whitespace-pre-line">{r.body}</p>}
      {r.reply && (
        <div className="ml-3 border-l-2 border-line pl-3 text-sm">
          <p className="text-xs font-medium text-muted">คำตอบจาก{trainerName ? ` ${trainerName}` : "เทรนเนอร์"}</p>
          <p className="break-words whitespace-pre-line">{r.reply}</p>
        </div>
      )}
      {children}
    </li>
  );
}
