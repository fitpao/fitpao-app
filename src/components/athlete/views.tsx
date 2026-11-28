// Read-only views shared by the athlete page (client) and the coach's athlete tab
import { AlertTriangle, CheckCircle2, FileText, Siren } from "lucide-react";
import { BP_CAT, bpCat, MARKERS, markersFor, refText, ROUTE_LABEL, status, STATUS_WORD, type Alert, type BpLog, type LabResult, type MedEntry, type MedNote, type Sex } from "@/lib/athlete";
import { formatDateTime, formatThaiDate, toLocalISODate } from "@/lib/dates";
import { Badge } from "@/components/ui/misc";

export function AlertList({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length)
    return (
      <p className="flex items-center gap-2 rounded-[10px] bg-green-soft px-4 py-3 text-[15px] text-green">
        <CheckCircle2 size={18} aria-hidden /> ค่าล่าสุดอยู่ในเกณฑ์ปกติ
      </p>
    );
  return (
    <ul className="flex flex-col gap-2">
      {alerts.map((a) => (
        <li key={a.key} className={`flex gap-3 rounded-[10px] px-4 py-3 ${a.tone === "red" ? "bg-red-soft" : "bg-yellow-soft"}`}>
          {a.tone === "red" ? <Siren size={20} className="mt-0.5 shrink-0 text-red" aria-hidden /> : <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden />}
          <div className="min-w-0">
            <p className={`font-semibold ${a.tone === "red" ? "text-red" : ""}`}>{a.title}</p>
            <p className="num text-sm">{a.detail}</p>
            {a.advice && <p className="mt-1 text-sm">{a.advice}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));
const CELL = { green: "", yellow: "bg-yellow-soft", red: "bg-red-soft text-red font-semibold" } as const;

/** markers × the latest four tests; colour + the word สูง/ต่ำ so it never relies on colour alone */
export function LabTable({ labs, sex, fileUrls }: { labs: LabResult[]; sex: Sex; fileUrls: Record<string, string> }) {
  const cols = [...labs].sort((a, b) => b.test_date.localeCompare(a.test_date)).slice(0, 4);
  if (!cols.length) return <p className="p-4 text-[15px] text-muted">ยังไม่มีผลเลือด</p>;
  const rows = markersFor(sex).filter((m) => cols.some((c) => c[m] != null));
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-4 py-2 font-normal">รายการ</th>
            <th className="px-2 py-2 font-normal">ช่วงปกติ</th>
            {cols.map((c) => (
              <th key={c.id} className="px-2 py-2 text-right font-normal">
                <span className="block font-medium text-ink">{formatThaiDate(c.test_date, "short")}</span>
                {c.file_path && fileUrls[c.file_path] && (
                  <a href={fileUrls[c.file_path]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-ink"><FileText size={12} aria-hidden /> ใบผล</a>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((m) => (
            <tr key={m}>
              <th scope="row" className="px-4 py-2 text-left font-normal">
                <span className="font-medium">{MARKERS[m].short}</span> <span className="text-xs text-muted">{MARKERS[m].unit}</span>
              </th>
              <td className="num px-2 py-2 text-muted">{refText(m, sex)}</td>
              {cols.map((c) => {
                const raw = c[m];
                if (raw == null) return <td key={c.id} className="px-2 py-2 text-right text-muted">-</td>;
                const v = Number(raw);
                const st = status(m, v, sex);
                return (
                  <td key={c.id} className="px-1 py-1 text-right">
                    <span className={`num inline-block rounded px-1.5 py-0.5 ${CELL[st.tone]}`}>
                      {fmt(v)}{st.s !== "ok" && <span className="ml-1 text-xs">{STATUS_WORD[st.s]}</span>}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** systolic and diastolic over time; one axis (both mmHg), reference lines at 130/80 */
export function BpChart({ bps }: { bps: Pick<BpLog, "id" | "measured_at" | "sys" | "dia" | "pulse">[] }) {
  const pts = [...bps].sort((a, b) => a.measured_at.localeCompare(b.measured_at));
  if (pts.length < 2) return <p className="text-sm text-muted">บันทึกอย่างน้อย 2 ครั้งเพื่อดูกราฟ</p>;
  // phones get a narrower drawing so 11px labels are not scaled down to unreadable sizes
  return (
    <>
      <div className="md:hidden"><BpSvg pts={pts} W={340} H={200} /></div>
      <div className="hidden md:block"><BpSvg pts={pts} W={640} H={220} /></div>
    </>
  );
}

function BpSvg({ pts, W, H }: { pts: Pick<BpLog, "id" | "measured_at" | "sys" | "dia" | "pulse">[]; W: number; H: number }) {
  const L = 34, R = 40, T = 14, B = 26;
  const lo = Math.min(60, ...pts.map((p) => p.dia)) - 5, hi = Math.max(150, ...pts.map((p) => p.sys)) + 5;
  const t0 = new Date(pts[0].measured_at).getTime(), t1 = new Date(pts.at(-1)!.measured_at).getTime();
  const x = (ts: string) => L + ((new Date(ts).getTime() - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const last = pts.at(-1)!;
  const series = [
    { key: "sys", label: "ตัวบน", color: "var(--series-1)" },
    { key: "dia", label: "ตัวล่าง", color: "var(--series-2)" },
  ] as const;
  return (
    <figure className="flex flex-col gap-2">
      <ul className="flex gap-4 text-xs text-muted" aria-hidden>
        {series.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: s.color }} /> {s.label}</li>
        ))}
        <li className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-muted" /> เกณฑ์ 130/80</li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`ความดัน ${pts.length} ครั้ง ล่าสุด ${last.sys}/${last.dia} mmHg`}>
        {[80, 120, 130].filter((v) => v > lo && v < hi).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 120 ? "var(--line)" : "var(--muted)"} strokeDasharray={v === 120 ? undefined : "4 4"} strokeWidth="1" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{v}</text>
          </g>
        ))}
        {series.map((s) => (
          <polyline key={s.key} points={pts.map((p) => `${x(p.measured_at)},${y(p[s.key])}`).join(" ")} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
        ))}
        {pts.map((p) => (
          <g key={p.id}>
            {series.map((s) => <circle key={s.key} cx={x(p.measured_at)} cy={y(p[s.key])} r="4" fill={s.color} stroke="var(--surface)" strokeWidth="2" />)}
            {/* hit target taller than the marks, with the reading as a tooltip */}
            <rect x={x(p.measured_at) - 8} y={T} width="16" height={H - T - B} fill="transparent">
              <title>{`${formatDateTime(p.measured_at)} · ${p.sys}/${p.dia} mmHg${p.pulse ? ` · ชีพจร ${p.pulse}` : ""} · ${BP_CAT[bpCat(p.sys, p.dia)].label}`}</title>
            </rect>
          </g>
        ))}
        <text x={x(last.measured_at) + 8} y={y(last.sys) + 4} fontSize="12" fontWeight="600" fill="var(--ink)">{last.sys}</text>
        <text x={x(last.measured_at) + 8} y={y(last.dia) + 4} fontSize="12" fontWeight="600" fill="var(--ink)">{last.dia}</text>
        <text x={L} y={H - 6} fontSize="11" fill="var(--muted)">{formatThaiDate(toLocalISODate(pts[0].measured_at), "short")}</text>
        <text x={W - R} y={H - 6} fontSize="11" fill="var(--muted)" textAnchor="end">{formatThaiDate(toLocalISODate(last.measured_at), "short")}</text>
      </svg>
    </figure>
  );
}

export function MedSummary({ m }: { m: MedEntry }) {
  return (
    <div className="min-w-0 flex-1 basis-56">
      <p className="font-medium">{m.name}</p>
      <p className="text-sm">{[m.dose, m.frequency, ROUTE_LABEL[m.route]].filter(Boolean).join(" · ")}</p>
      <p className="text-sm text-muted">
        {formatThaiDate(m.start_date, "short")} – {m.end_date ? formatThaiDate(m.end_date, "short") : "ปัจจุบัน"}
        {m.prescriber ? ` · ${m.prescriber}` : ""}
      </p>
      {m.note && <p className="mt-1 text-sm">{m.note}</p>}
    </div>
  );
}

export function MedThread({ notes, meId, names }: { notes: MedNote[]; meId: string; names: Record<string, string> }) {
  if (!notes.length) return null;
  return (
    <ol className="flex flex-col gap-2">
      {notes.map((n) => (
        <li key={n.id} className={`rounded-md px-3 py-2 text-sm ${n.author_id === meId ? "bg-brand-soft" : "bg-surface-2"}`}>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="font-medium text-ink">{names[n.author_id] ?? "ผู้ใช้"}</span> {formatDateTime(n.created_at)}
            {n.ask && (n.resolved_at ? <Badge tone="green">ตอบแล้ว</Badge> : <Badge tone="yellow">ขอให้ตรวจสอบ</Badge>)}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words">{n.body}</p>
        </li>
      ))}
    </ol>
  );
}
