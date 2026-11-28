"use client";

import { useState } from "react";

/**
 * Net income per month, stacked by channel (README 6.32): online (series 1) under ที่ยิม/นอกสถานที่ (series 2), a 2px
 * surface gap between the two, rounded top, a legend, and the month's numbers on hover or focus (the latest by default).
 */
export interface MonthSplit { month: string; online: number; onsite: number; total: number; count: number }

const baht = (s: number) => `฿${Math.round(s / 100).toLocaleString("th-TH")}`;
const label = (m: string, style: "short" | "long" = "short") =>
  new Intl.DateTimeFormat("th-TH", { month: style, year: style === "long" ? "numeric" : undefined, timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
function niceMax(v: number) {
  const mag = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((x) => x >= v) ?? v;
}

export function IncomeChart({ months, showOnsite }: { months: MonthSplit[]; showOnsite: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceMax(Math.max(...months.map((m) => m.total), 1));
  const show = hover ?? months.length - 1;
  const cur = months[show];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-series-1" aria-hidden /> เทรนออนไลน์</span>
        {showOnsite && <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-series-2" aria-hidden /> เทรนที่ยิม/นอกสถานที่</span>}
        <span className="num ml-auto text-muted" aria-live="polite">
          {label(cur.month, "long")}: <b className="text-ink">{baht(cur.total)}</b>{showOnsite && cur.total ? ` (ออนไลน์ ${baht(cur.online)} · ที่ยิม ${baht(cur.onsite)})` : ""}
        </span>
      </div>
      <div className="relative h-44" onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${f * 100}%` }}>
            <span className="num absolute -top-2.5 left-0 bg-surface pr-1 text-[11px] text-muted">{f ? baht(top * f) : "0"}</span>
          </div>
        ))}
        <ol className="absolute inset-y-0 right-0 left-14 flex items-end gap-3">
          {months.map((m, i) => {
            const on = i === show;
            return (
              <li key={m.month} className="flex h-full flex-1 flex-col justify-end">
                <button type="button" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                  className="flex h-full w-full flex-col items-center justify-end"
                  aria-label={`${label(m.month, "long")} รายได้สุทธิ ${baht(m.total)}${showOnsite ? ` ออนไลน์ ${baht(m.online)} ที่ยิม ${baht(m.onsite)}` : ""}`}>
                  {/* the top segment carries the rounded end; a 2px gap of surface separates the two */}
                  {m.onsite > 0 && <span className={`block w-full max-w-10 rounded-t-[4px] bg-series-2 ${on ? "" : "opacity-55"}`} style={{ height: `${(m.onsite / top) * 100}%`, minHeight: 2 }} />}
                  {m.onsite > 0 && m.online > 0 && <span className="block h-[2px] w-full max-w-10 bg-surface" />}
                  {m.online > 0 && <span className={`block w-full max-w-10 bg-series-1 ${m.onsite > 0 ? "" : "rounded-t-[4px]"} ${on ? "" : "opacity-55"}`} style={{ height: `${(m.online / top) * 100}%`, minHeight: 2 }} />}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <ol className="ml-14 flex gap-3" aria-hidden>
        {months.map((m, i) => <li key={m.month} className={`flex-1 text-center text-xs ${i === show ? "font-semibold text-ink" : "text-muted"}`}>{label(m.month)}</li>)}
      </ol>
    </div>
  );
}
