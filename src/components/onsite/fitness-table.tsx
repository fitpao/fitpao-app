import { BAND_LABEL, bpFlag, TESTS, testBand, type Band } from "@/lib/fitness";
import { formatThaiDate } from "@/lib/dates";

export interface FitnessRow { id: string; day: string; rhr: number | null; sys: number | null; dia: number | null; pushup: number | null; plank: number | null; reach: number | string | null; step: number | null; posture: string[]; note: string | null }
const BAND: Record<Band, string> = { good: "bg-green-soft text-green", ok: "bg-yellow-soft text-ink", work: "bg-red-soft text-red" };

/** the last three test days side by side (oldest left); the BP screen is marked, never diagnosed */
export function FitnessTable({ rows }: { rows: FitnessRow[] }) {
  const cols = [...rows].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 3).reverse();
  if (!cols.length) return null;
  const last = cols[cols.length - 1];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-2 font-medium">รายการ</th>{cols.map((a) => <th key={a.id} className="num px-3 py-2 font-medium whitespace-nowrap">{formatThaiDate(a.day, "short")}</th>)}</tr></thead>
        <tbody>
          <tr className="border-b border-line"><td className="px-4 py-2">ชีพจรขณะพัก</td>{cols.map((a) => <td key={a.id} className="num px-3 py-2">{a.rhr ?? "-"}</td>)}</tr>
          <tr className="border-b border-line"><td className="px-4 py-2">ความดัน</td>{cols.map((a) => <td key={a.id} className={`num px-3 py-2 ${bpFlag(a.sys, a.dia) ? "font-semibold text-red" : ""}`}>{a.sys ?? "-"}/{a.dia ?? "-"}</td>)}</tr>
          {TESTS.map((t) => (
            <tr key={t.key} className="border-b border-line last:border-0">
              <td className="px-4 py-2">{t.label} <span className="text-xs text-muted">({t.unit})</span></td>
              {cols.map((a) => {
                const v = a[t.key] == null ? null : Number(a[t.key]);
                const b = testBand(t.key, v);
                return <td key={a.id} className="num px-3 py-2 whitespace-nowrap">{v ?? "-"} {b && <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[11px] ${BAND[b]}`}>{BAND_LABEL[b]}</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {last.posture.length > 0 && <p className="px-4 py-2 text-sm text-muted">ท่าทางครั้งล่าสุด: {last.posture.join(", ")}</p>}
      {last.note && <p className="px-4 pb-3 text-sm whitespace-pre-line">{last.note}</p>}
      {cols.some((a) => bpFlag(a.sys, a.dia)) && <p className="px-4 pb-3 text-xs text-red">ความดันตัวเลขสีแดงสูงกว่าเกณฑ์คัดกรอง ควรปรึกษาแพทย์ (เป็นการคัดกรองเบื้องต้น ไม่ใช่การวินิจฉัย)</p>}
    </div>
  );
}
