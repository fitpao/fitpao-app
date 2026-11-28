import Link from "next/link";
import { Check, Dumbbell, Minus, Moon, X } from "lucide-react";
import { weekTrainSummary, type DayState } from "@/lib/week";

const DAY = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
const DAY_FULL = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
const WORD: Record<DayState, string> = { done: "ฝึกแล้ว", missed: "พลาด", today: "วันนี้ยังไม่ได้ฝึก", upcoming: "ยังไม่ถึงวัน", rest: "วันพัก", none: "ไม่มีโปรแกรม" };

/**
 * ฝึกสัปดาห์นี้ (README 6.42): "ฝึกแล้ว 2/4 วัน" plus a circle per day (จ–อา): green tick = done, navy ring = today,
 * dumbbell = still to come, red dash = missed, moon = rest. On the client home (the whole card opens เทรนออนไลน์) and
 * at the top of the online page. Replaces the barbell drawing.
 */
export function WeekTrain({ days, today, href }: { days: { date: string; state: DayState }[]; today: string; href?: string }) {
  const s = weekTrainSummary(days);
  if (!s.total) return null;
  const body = (
    <>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted">ฝึกสัปดาห์นี้</p>
          <p className="num text-[32px] leading-tight font-bold">
            {s.done}<span className="text-xl font-semibold text-muted"> / {s.total} วัน</span>
          </p>
        </div>
        <p className={`pb-1.5 text-right text-sm font-semibold ${s.done === s.total ? "text-green" : "text-brand-ink"}`}>{s.note}</p>
      </div>
      <ul className="mt-3 grid grid-cols-7 gap-1" aria-label={`สัปดาห์นี้ฝึกแล้ว ${s.done} จาก ${s.total} วัน`}>
        {days.map((d, i) => {
          const isToday = d.date === today;
          const ring = isToday ? "ring-2 ring-navy ring-offset-2 ring-offset-surface" : "";
          const base = "grid size-10 place-items-center rounded-full sm:size-11";
          const dot =
            d.state === "done" ? <span className={`${base} bg-green text-on-accent ${ring}`}><Check size={20} strokeWidth={3} aria-hidden /></span> :
            d.state === "missed" ? <span className={`${base} border border-dashed border-red bg-red-soft text-red ${ring}`}><X size={16} strokeWidth={2.5} aria-hidden /></span> :
            d.state === "today" ? <span className={`${base} bg-brand-soft text-brand-ink ${ring}`}><Dumbbell size={19} aria-hidden /></span> :
            d.state === "upcoming" ? <span className={`${base} border border-line bg-surface-2 text-muted`}><Dumbbell size={17} aria-hidden /></span> :
            d.state === "rest" ? <span className={`${base} text-muted ${ring}`}><Moon size={17} aria-hidden /></span> :
            <span className={`${base} ${ring}`}><Minus size={14} className="text-line" aria-hidden /></span>;
          return (
            <li key={d.date} className="flex flex-col items-center gap-1" aria-label={`${DAY_FULL[i]}${isToday ? " (วันนี้)" : ""}: ${WORD[d.state]}`}>
              {dot}
              <span className={`text-xs ${isToday ? "font-bold text-ink" : "text-muted"}`} aria-hidden>{DAY[i]}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
  const cls = "block rounded-[16px] border border-line bg-surface px-4 py-3.5";
  return href ? <Link href={href} className={`${cls} hover:bg-surface-2`}>{body}</Link> : <section className={cls}>{body}</section>;
}
