import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, formatThaiDate, weekDates } from "@/lib/dates";

export type DayMark = "done" | "planned" | "rest" | "missed";

/** แถบเลือกวันรายสัปดาห์ ใช้ร่วมกันระหว่างหน้า "ฝึก" และ "อาหาร" */
export function DateStrip({
  selected,
  today,
  basePath,
  marks = {},
}: {
  selected: string;
  today: string;
  basePath: string;
  marks?: Record<string, DayMark | undefined>;
}) {
  const days = weekDates(selected);
  const dot: Record<DayMark, string> = {
    done: "bg-green",
    planned: "bg-series-1",
    rest: "bg-line",
    missed: "bg-red",
  };
  return (
    <nav className="flex items-center gap-1" aria-label="เลือกวัน">
      <Link
        href={`${basePath}?date=${addDays(days[0], -7)}`}
        className="rounded-md p-2 text-muted hover:bg-surface"
        aria-label="สัปดาห์ก่อน"
      >
        <ChevronLeft size={18} />
      </Link>
      <ol className="grid flex-1 grid-cols-7 gap-1">
        {days.map((d) => {
          const isSel = d === selected;
          const mark = marks[d];
          return (
            <li key={d}>
              <Link
                href={`${basePath}?date=${d}`}
                aria-current={isSel ? "date" : undefined}
                className={`flex flex-col items-center rounded-md py-1.5 transition-colors ${
                  isSel ? "bg-brand-fill text-on-brand shadow-[0_8px_16px_-10px_rgba(112,71,235,0.9)]" : "hover:bg-surface"
                }`}
              >
                <span className={`text-[11px] ${isSel ? "font-medium text-on-brand" : d === today ? "font-semibold text-brand-ink" : "text-muted"}`}>
                  {formatThaiDate(d, "weekdayShort")}
                </span>
                <span className="num text-base font-semibold">{Number(d.slice(8))}</span>
                <span className={`mt-0.5 size-1.5 rounded-full ${mark ? dot[mark] : "bg-transparent"}`} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ol>
      <Link
        href={`${basePath}?date=${addDays(days[0], 7)}`}
        className="rounded-md p-2 text-muted hover:bg-surface"
        aria-label="สัปดาห์ถัดไป"
      >
        <ChevronRight size={18} />
      </Link>
    </nav>
  );
}
