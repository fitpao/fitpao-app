// Weight over time: one series, thin line, markers with native tooltips, the latest value labelled directly.
import { formatThaiDate } from "@/lib/dates";
import type { BodyLog } from "@/types/db";

export function WeightChart({ logs }: { logs: Pick<BodyLog, "log_date" | "weight_kg">[] }) {
  const pts = [...logs].sort((a, b) => a.log_date.localeCompare(b.log_date)).map((l) => ({ d: l.log_date, v: Number(l.weight_kg) }));
  if (pts.length < 2) return <p className="text-sm text-muted">บันทึกอย่างน้อย 2 ครั้งเพื่อดูกราฟ</p>;
  const W = 640, H = 200, L = 40, R = 56, T = 12, B = 28;
  const lo = Math.floor(Math.min(...pts.map((p) => p.v)) - 1), hi = Math.ceil(Math.max(...pts.map((p) => p.v)) + 1);
  const t0 = new Date(pts[0].d).getTime(), t1 = new Date(pts.at(-1)!.d).getTime() || t0 + 1;
  const x = (d: string) => L + ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - T - B);
  const last = pts.at(-1)!;
  const change = Math.round((last.v - pts[0].v) * 10) / 10;
  return (
    <figure className="flex flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`น้ำหนัก ${pts[0].v} → ${last.v} kg (${change > 0 ? "+" : ""}${change} kg)`}>
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{Math.round(v)}</text>
          </g>
        ))}
        <polyline points={pts.map((p) => `${x(p.d)},${y(p.v)}`).join(" ")} fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round" />
        {pts.map((p) => (
          <circle key={p.d} cx={x(p.d)} cy={y(p.v)} r="4.5" fill="var(--series-1)" stroke="var(--surface)" strokeWidth="2">
            <title>{`${formatThaiDate(p.d, "short")}: ${p.v} kg`}</title>
          </circle>
        ))}
        <text x={x(last.d) + 8} y={y(last.v) + 4} fontSize="12" fontWeight="600" fill="var(--ink)">{last.v} kg</text>
        <text x={L} y={H - 8} fontSize="11" fill="var(--muted)">{formatThaiDate(pts[0].d, "short")}</text>
        <text x={W - R} y={H - 8} fontSize="11" fill="var(--muted)" textAnchor="end">{formatThaiDate(last.d, "short")}</text>
      </svg>
    </figure>
  );
}
