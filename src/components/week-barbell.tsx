import { formatThaiDate } from "@/lib/dates";

import type { DayState } from "@/lib/week";
export { weekStates, type DayState } from "@/lib/week";

/**
 * ความสม่ำเสมอรายสัปดาห์ในรูปบาร์เบล: 1 แผ่น = 1 วัน (จันทร์→อาทิตย์)
 * แผ่นใหญ่ = วันฝึก, แผ่นเล็ก = วันพัก, เขียว = เสร็จ, แดง = พลาด, กรอบน้ำเงิน = วันนี้
 */
export function WeekBarbell({ days, today }: { days: { date: string; state: DayState }[]; today: string }) {
  const trainingDays = days.filter((d) => d.state !== "rest" && d.state !== "none");
  const done = days.filter((d) => d.state === "done").length;
  const slot = 44;
  const x0 = 20;
  const width = x0 * 2 + slot * 7;

  return (
    <figure className="w-full">
      <svg
        viewBox={`0 0 ${width} 124`}
        className="w-full"
        role="img"
        aria-label={`สัปดาห์นี้ฝึกเสร็จ ${done} จาก ${trainingDays.length} วัน`}
      >
        {/* แกนบาร์ + ปลอกล็อก */}
        <rect x="2" y="48" width={width - 4} height="5" rx="2.5" fill="var(--bar)" />
        <rect x="8" y="40" width="6" height="21" rx="2" fill="var(--bar)" />
        <rect x={width - 14} y="40" width="6" height="21" rx="2" fill="var(--bar)" />

        {days.map((d, i) => {
          const cx = x0 + slot * i + slot / 2;
          const isToday = d.date === today;
          const big = d.state !== "rest" && d.state !== "none";
          const w = big ? 24 : 12;
          const h = big ? 82 : 38;
          const y = 50.5 - h / 2;
          const style: Record<DayState, { fill: string; stroke: string; dash?: string }> = {
            done: { fill: "var(--green)", stroke: "var(--green)" },
            missed: { fill: "var(--red-soft)", stroke: "var(--red)", dash: "4 3" },
            today: { fill: "var(--surface-2)", stroke: "var(--navy)" },
            upcoming: { fill: "var(--surface-2)", stroke: "var(--line)" },
            rest: { fill: "var(--line)", stroke: "var(--line)" },
            none: { fill: "transparent", stroke: "transparent" },
          };
          const s = style[d.state];
          return (
            <g key={d.date}>
              {d.state === "none" ? (
                <circle cx={cx} cy="50.5" r="3" fill="var(--line)" />
              ) : (
                <rect
                  x={cx - w / 2}
                  y={y}
                  width={w}
                  height={h}
                  rx={big ? 5 : 3}
                  fill={s.fill}
                  stroke={s.stroke}
                  strokeWidth={isToday ? 2.5 : 1.5}
                  strokeDasharray={s.dash}
                />
              )}
              {d.state === "done" && (
                <path
                  d={`M${cx - 5} 51 l3.5 3.5 l6.5 -7`}
                  fill="none"
                  stroke="white"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <text
                x={cx}
                y="114"
                textAnchor="middle"
                fontSize="12"
                fontWeight={isToday ? 700 : 400}
                fill={isToday ? "var(--ink)" : "var(--muted)"}
                fontFamily="var(--font-sans)"
              >
                {formatThaiDate(d.date, "weekdayShort")}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="num text-sm font-semibold text-ink">
          {done}/{trainingDays.length} วันฝึก
        </span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-green" />เสร็จ</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm border border-red bg-red-soft" />พลาด</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-1.5 rounded-sm bg-line" />วันพัก</span>
      </figcaption>
    </figure>
  );
}

/** เวอร์ชันย่อสำหรับตารางลูกค้าของเทรนเนอร์ */
export function MiniWeek({ days }: { days: { date: string; state: DayState }[] }) {
  const done = days.filter((d) => d.state === "done").length;
  const total = days.filter((d) => d.state !== "rest" && d.state !== "none").length;
  const cls: Record<DayState, string> = {
    done: "h-5 w-2.5 bg-green",
    missed: "h-5 w-2.5 border border-dashed border-red bg-red-soft",
    today: "h-5 w-2.5 border-2 border-navy bg-surface-2",
    upcoming: "h-5 w-2.5 border border-line bg-surface-2",
    rest: "h-2.5 w-1.5 bg-line",
    none: "size-1 rounded-full bg-line",
  };
  return (
    <span className="inline-flex items-center gap-2" aria-label={`ฝึกเสร็จ ${done} จาก ${total} วัน`}>
      <span className="relative inline-flex h-5 items-center gap-1" aria-hidden>
        <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-bar/60" />
        {days.map((d) => (
          <span key={d.date} className={`relative rounded-[2px] ${cls[d.state]}`} />
        ))}
      </span>
      <span className="num text-sm text-muted">
        {done}/{total}
      </span>
    </span>
  );
}
