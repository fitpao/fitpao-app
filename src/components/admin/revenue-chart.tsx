import { compactBaht, monthLabel } from "@/lib/admin-stats";
import { formatTHB } from "@/lib/format";

/** Gross takings per month: one series, so no legend; latest month labelled; hover shows the split */
type Row = { month: string; gross: number; fee: number; coach: number; count: number };
export function RevenueChart({ data, tip, label = "รายรับ" }: { data: Row[]; tip?: (d: Row) => string; label?: string }) {
  const W = 560, H = 200, L = 48, R = 12, T = 18, B = 26;
  const max = Math.max(1, ...data.map((d) => d.gross));
  const step = niceStep(max / 3);
  const top = Math.ceil(max / step) * step;
  const bw = Math.min(40, ((W - L - R) / data.length) * 0.55);
  const x = (i: number) => L + ((i + 0.5) * (W - L - R)) / data.length;
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const last = data.at(-1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} ${data.length} เดือน เดือนล่าสุด ${last ? formatTHB(last.gross) : "-"}`}>
      {[0, step, step * 2, step * 3].filter((v) => v <= top).map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{compactBaht(v)}</text>
        </g>
      ))}
      {data.map((d, i) => {
        const h = Math.max(0, y(0) - y(d.gross));
        return (
          <g key={d.month}>
            {h > 0 && <path d={bar(x(i) - bw / 2, y(d.gross), bw, h, Math.min(4, h))} fill="var(--series-1)" />}
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{monthLabel(d.month)}</text>
            <rect x={x(i) - (W - L - R) / data.length / 2} y={T} width={(W - L - R) / data.length} height={H - T - B} fill="transparent">
              <title>{tip ? tip(d) : `${monthLabel(d.month)} · รับ ${formatTHB(d.gross)} (${d.count} รายการ) · ค่าธรรมเนียมแพลตฟอร์ม ${formatTHB(d.fee)} · ส่วนของโค้ช ${formatTHB(d.coach)}`}</title>
            </rect>
          </g>
        );
      })}
      {last && last.gross > 0 && (
        <text x={x(data.length - 1)} y={y(last.gross) - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--ink)">{compactBaht(last.gross)}</text>
      )}
    </svg>
  );
}

/** bar with rounded top corners only, anchored to the baseline */
function bar(x: number, y: number, w: number, h: number, r: number) {
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
