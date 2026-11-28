import Link from "next/link";
import { Check, ChevronRight, Undo2 } from "lucide-react";
import type { Flag } from "@/lib/monitor";
import { snoozeFlag, unsnoozeFlag } from "@/actions/monitor";
import type { DayState } from "@/lib/week";
import { formatThaiDate } from "@/lib/dates";

const DOT = { red: "bg-red", yellow: "bg-yellow", blue: "bg-series-1" } as const;
const TONE_ORDER = { red: 0, yellow: 1, blue: 2 } as const;
export const byUrgency = (a: Flag, b: Flag) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone];

/** To-dos with a link to act on each; non-safety items can be marked as handled for a few days */
export function FlagList({ flags, hidden = [], names }: { flags: Flag[]; hidden?: Flag[]; names?: Record<string, string> }) {
  if (!flags.length && !hidden.length) return <p className="p-4 text-[15px] text-muted">ไม่มีงานค้าง</p>;
  return (
    <>
      <ul className="divide-y divide-line">
        {flags.map((f) => (
          <li key={f.key} className="flex items-center gap-3 px-4 py-2.5">
            <span className={`size-2 shrink-0 rounded-full ${DOT[f.tone]}`} aria-hidden />
            <span className="sr-only">{f.tone === "red" ? "ด่วน" : f.tone === "yellow" ? "ควรติดตาม" : "งานประจำ"}</span>
            <p className="min-w-0 flex-1 text-[15px]">
              {names && <span className="font-semibold">{names[f.clientId]?.split(" ")[0] ?? ""} </span>}
              {f.text}
            </p>
            <Link href={f.href} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-brand-ink">
              {f.action} <ChevronRight size={16} aria-hidden />
            </Link>
            {f.dismissible && (
              <form action={snoozeFlag}>
                <input type="hidden" name="client_id" value={f.clientId} />
                <input type="hidden" name="kind" value={f.kind} />
                <button type="submit" className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-ink" title="จัดการแล้ว (ซ่อน 3 วัน)" aria-label={`จัดการแล้ว: ${f.text}`}>
                  <Check size={16} />
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {hidden.length > 0 && (
        <details className="border-t border-line">
          <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted">จัดการแล้ว {hidden.length} รายการ (ซ่อนไว้ 3 วัน)</summary>
          <ul className="divide-y divide-line border-t border-line">
            {hidden.map((f) => (
              <li key={f.key} className="flex items-center gap-3 px-4 py-2 text-sm text-muted">
                <span className="min-w-0 flex-1">{names && `${names[f.clientId]?.split(" ")[0] ?? ""} `}{f.text}</span>
                <form action={unsnoozeFlag}>
                  <input type="hidden" name="client_id" value={f.clientId} />
                  <input type="hidden" name="kind" value={f.kind} />
                  <button type="submit" className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-surface-2 hover:text-ink"><Undo2 size={14} aria-hidden /> แสดงอีกครั้ง</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const CELL: Record<DayState, string> = {
  done: "bg-green border-green",
  missed: "bg-red-soft border-red border-dashed",
  today: "bg-brand-soft border-brand border-2",
  upcoming: "bg-brand-soft/60 border-brand/50",
  rest: "bg-line border-line h-2.5! self-center",
  none: "bg-transparent border-line border-dashed",
};
export const STATE_LABEL: Record<DayState, string> = { done: "ฝึกแล้ว", missed: "ไม่ได้ฝึก", today: "วันนี้", upcoming: "มีโปรแกรม", rest: "วันพัก", none: "ยังไม่มีโปรแกรม" };
const WEEKDAY = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];

/** This week + next week; with hrefFor each planned day links to its editor */
export function Timeline({
  days, today, size = "md", hrefFor,
}: { days: { date: string; state: DayState; title: string; workoutId: string | null }[]; today: string; size?: "sm" | "md"; hrefFor?: (workoutId: string) => string }) {
  const h = size === "sm" ? "h-5" : "h-9";
  const w = size === "sm" ? "w-3" : "w-full";
  const weeks = [days.slice(0, 7), days.slice(7, 14)];
  return (
    <div className={`flex ${size === "sm" ? "gap-2" : "gap-5"}`}>
      {weeks.map((wk, wi) => (
        <div key={wi} className={size === "sm" ? "flex gap-0.5" : "flex flex-1 flex-col gap-1.5"}>
          {size === "md" && <p className="text-xs text-muted">{wi === 0 ? "สัปดาห์นี้" : "สัปดาห์หน้า"}</p>}
          <ol className={size === "sm" ? "flex items-center gap-0.5" : "grid grid-cols-7 gap-1"}>
            {wk.map((d, i) => {
              const label = `${formatThaiDate(d.date, "dayMonth")} ${STATE_LABEL[d.state]}${d.title ? ` · ${d.title}` : ""}`;
              const cell = <span className={`block rounded-[3px] border ${h} ${w} ${CELL[d.state]}`} />;
              return (
                <li key={d.date} className="flex flex-col items-center gap-1" title={label}>
                  {hrefFor && d.workoutId && d.state !== "done" ? (
                    <Link href={hrefFor(d.workoutId)} aria-label={`แก้ ${label}`} className="block w-full hover:opacity-80">{cell}</Link>
                  ) : (
                    <span className="block w-full" aria-label={label} role="img">{cell}</span>
                  )}
                  {size === "md" && <span className={`text-[11px] ${d.date === today ? "font-bold text-brand-ink" : "text-muted"}`}>{WEEKDAY[i]}</span>}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

export function TimelineLegend() {
  const items: DayState[] = ["done", "missed", "upcoming", "rest", "none"];
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {items.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span className={`inline-block h-3 w-2.5 rounded-[2px] border ${CELL[s].replace("h-2.5! self-center", "")}`} aria-hidden /> {STATE_LABEL[s]}
        </li>
      ))}
    </ul>
  );
}
