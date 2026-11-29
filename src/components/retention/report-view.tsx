// The monthly report as the client sees it. No hooks: renders on the server (client pages)
// and inside the coach's live preview (client component).
import type { ReactNode } from "react";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import { formatThaiDate } from "@/lib/dates";
import { pct, REPORT_DAYS, signed } from "@/lib/report";
import type { ProgressReport } from "@/types/db";

export type ReportLike = Pick<ProgressReport, "stats" | "note" | "next_goals" | "period_start" | "period_end" | "month_no">;

export const reportTitle = (r: Pick<ProgressReport, "month_no">) => `สรุปความคืบหน้า เดือนที่ ${r.month_no}`;
export const reportPeriod = (r: Pick<ProgressReport, "period_start" | "period_end">) =>
  `${formatThaiDate(r.period_start, "short")} – ${formatThaiDate(r.period_end, "short")}`;

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">
      <span className="text-xs text-muted">{label}</span>
      <span className="num truncate font-display text-2xl font-semibold">{value}</span>
      {sub && <span className="num truncate text-xs text-muted">{sub}</span>}
    </div>
  );
}

function Meter({ label, a, b, unit }: { label: string; a: number; b: number; unit: string }) {
  const p = pct(a, b);
  return (
    <li className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3 text-[15px]">
        <span>{label}</span>
        <span className="num text-sm text-muted">{p == null ? "ไม่มีในเดือนนี้" : <><b className="text-ink">{p}%</b> · {a}/{b} {unit}</>}</span>
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        {p != null && <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, p)}%` }} />}
      </span>
    </li>
  );
}

const delta = (pair: [number, number] | null, unit: string) =>
  pair ? { value: `${signed(pair[1] - pair[0])} ${unit}`, sub: `${pair[0]} → ${pair[1]} ${unit}` } : null;

export function ReportView({ r, coachName, footer }: { r: ReportLike; coachName?: string; footer?: ReactNode }) {
  const s = r.stats;
  const train = pct(s.done, s.planned);
  const body = ([["น้ำหนักตัว", delta(s.weight, "kg")], ["รอบเอว", delta(s.waist, "cm")], ["ไขมัน", delta(s.bodyFat, "%")]] as const).filter(([, d]) => d);
  const tiles = [
    { label: "ฝึกครบ", value: train == null ? "-" : `${train}%`, sub: s.planned ? `${s.done}/${s.planned} ครั้ง` : "ยังไม่มีโปรแกรม" },
    ...body.map(([label, d]) => ({ label, value: d!.value, sub: d!.sub })),
    { label: "น้ำหนักที่ยกรวม", value: s.volumeKg ? `${(s.volumeKg / 1000).toLocaleString("th-TH", { maximumFractionDigits: 1 })} ตัน` : "-", sub: "น้ำหนัก × ครั้ง ทั้งเดือน" },
  ].slice(0, 4);

  return (
    <article className="flex flex-col gap-4" aria-label={reportTitle(r)}>
      <header className="rounded-[14px] bg-nav p-5 text-on-accent">
        <p className="num text-sm opacity-80">{reportPeriod(r)} · {REPORT_DAYS} วัน</p>
        <h2 className="mt-0.5 font-display text-2xl font-semibold">{reportTitle(r)}</h2>
        {coachName && <p className="mt-3 text-sm opacity-85">จาก{coachName}</p>}
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{tiles.map((t) => <Tile key={t.label} {...t} />)}</div>

      {r.note.trim() && (
        <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
          <h3 className="mb-1.5 font-semibold">จากโค้ช</h3>
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{r.note}</p>
        </section>
      )}

      <div className={`grid gap-4 md:items-start ${s.lifts.length ? "md:grid-cols-2" : ""}`}>
        <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
          <h3 className="mb-3 font-semibold">วินัยเดือนนี้</h3>
          <ul className="flex flex-col gap-3.5">
            <Meter label="การฝึก" a={s.done} b={s.planned} unit="ครั้ง" />
            <Meter label="ส่งรูปอาหาร" a={s.mealPhotoDays} b={REPORT_DAYS} unit="วัน" />
            {s.supps && s.supps.due > 0 && <Meter label="อาหารเสริมตามตาราง" a={s.supps.taken} b={s.supps.due} unit="ครั้ง" />}
            {s.formChecks > 0 && <li className="text-sm text-muted">ส่งคลิปตรวจฟอร์ม <span className="num">{s.formChecks}</span> คลิป</li>}
          </ul>
        </section>
        {s.lifts.length > 0 && (
          <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)]">
            <h3 className="px-4 pt-4 pb-2 font-semibold">ความแข็งแรง</h3>
            <ul className="divide-y divide-line">
              {s.lifts.map((l) => {
                const up = l.to > l.from;
                const Icon = up ? TrendingUp : TrendingDown;
                return (
                  <li key={l.name} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                    <Icon size={18} className={up ? "shrink-0 text-green" : "shrink-0 text-muted"} aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                    <span className="num shrink-0 text-muted">
                      {l.from} <ArrowRight size={12} className="inline" aria-label="เป็น" /> <b className="text-ink">{l.to} kg</b>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {r.next_goals.length > 0 && (
        <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
          <h3 className="mb-2 font-semibold">เป้าหมายเดือนหน้า</h3>
          <ol className="flex flex-col gap-2">
            {r.next_goals.map((g, i) => (
              <li key={i} className="flex items-start gap-3 text-[15px]">
                <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink">{i + 1}</span>
                <span className="min-w-0 break-words">{g}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {footer}
    </article>
  );
}
