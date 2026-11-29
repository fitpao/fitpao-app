"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";

/**
 * /admin/pricing: the packs by the session and the monthly plans, added and removed with a button (README 6.36).
 * The form posts one row per field set (`pack_sessions_0`, `pack_off_0`, `pack_days_0`, … / `plan_months_0`, …);
 * the server checks every value again. Row 0 of the packs is the trial (1 session): its size can't change.
 */
const baht = (satang: number) => `฿${Math.round(satang / 100).toLocaleString("th-TH")}`;

export function PackRows({ initial, max, maxSessions, exampleRate, exampleLabel }: {
  initial: { sessions: number; off: number; days: number }[]; max: number; maxSessions: number; exampleRate: number; exampleLabel: string;
}) {
  const [rows, setRows] = useState(() => initial.map((r, i) => ({ key: i, sessions: String(r.sessions), off: String(r.off), days: String(r.days) })));
  const [next, setNext] = useState(initial.length);
  const set = (key: number, f: "sessions" | "off" | "days", v: string) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [f]: v } : r)));
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2" aria-label="แพ็กเป็นครั้ง">
        {rows.map((r, i) => {
          const n = Number(r.sessions), off = Number(r.off) || 0;
          const trial = i === 0;
          return (
            <li key={r.key} className="flex flex-wrap items-end gap-3 rounded-[16px] border border-line p-3">
              {trial ? (
                <><input type="hidden" name={`pack_sessions_${i}`} value="1" /><span className="flex h-10 w-24 items-center text-[15px] font-semibold">ทดลอง 1 ครั้ง</span></>
              ) : (
                <Label>จำนวนครั้ง<Input name={`pack_sessions_${i}`} type="number" inputMode="numeric" min={2} max={maxSessions} value={r.sessions} onChange={(e) => set(r.key, "sessions", e.target.value)} required className="num w-24" /></Label>
              )}
              {!trial && <Label>ส่วนลด (%)<Input name={`pack_off_${i}`} type="number" inputMode="decimal" min={0} max={50} step={0.5} value={r.off} onChange={(e) => set(r.key, "off", e.target.value)} className="num w-20" /></Label>}
              <Label>ใช้ได้ (วัน)<Input name={`pack_days_${i}`} type="number" inputMode="numeric" min={1} max={730} value={r.days} onChange={(e) => set(r.key, "days", e.target.value)} required className="num w-24" /></Label>
              {!trial && n > 1 && <span className="num pb-2.5 text-sm text-muted">{exampleLabel} {baht(Math.round((exampleRate * n * (1 - off / 100)) / 100) * 100)}</span>}
              {!trial && <Button type="button" size="sm" variant="ghost" className="ml-auto text-red" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={16} aria-hidden /> ลบ</Button>}
            </li>
          );
        })}
      </ul>
      {rows.length < max && (
        <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => {
          const biggest = Math.max(...rows.map((r) => Number(r.sessions) || 0));
          const last = rows[rows.length - 1];
          setRows((rs) => [...rs, { key: next, sessions: String(Math.min(maxSessions, biggest + 10)), off: last?.off ?? "0", days: String(Math.min(730, (Number(last?.days) || 30) + 30)) }]);
          setNext((x) => x + 1);
        }}><Plus size={16} aria-hidden /> เพิ่มแพ็ก</Button>
      )}
    </div>
  );
}

export function MonthlyRows({ initial, max, maxMonths, exampleRate, exampleLabel }: {
  initial: { months: number; off: number }[]; max: number; maxMonths: number; exampleRate: number; exampleLabel: string;
}) {
  const [rows, setRows] = useState(() => initial.map((r, i) => ({ key: i, months: String(r.months), off: String(r.off) })));
  const [next, setNext] = useState(initial.length);
  const set = (key: number, f: "months" | "off", v: string) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [f]: v } : r)));
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2" aria-label="แพ็กเหมาเดือน">
        {rows.map((r, i) => {
          const m = Number(r.months), off = Number(r.off) || 0;
          return (
            <li key={r.key} className="flex flex-wrap items-end gap-3 rounded-[16px] border border-line p-3">
              <Label>จำนวนเดือน<Input name={`plan_months_${i}`} type="number" inputMode="numeric" min={1} max={maxMonths} value={r.months} onChange={(e) => set(r.key, "months", e.target.value)} required className="num w-24" /></Label>
              <Label>ส่วนลด (%)<Input name={`plan_off_${i}`} type="number" inputMode="decimal" min={0} max={50} step={0.5} value={r.off} onChange={(e) => set(r.key, "off", e.target.value)} className="num w-20" /></Label>
              {m > 0 && <span className="num pb-2.5 text-sm text-muted">{exampleLabel} {baht(Math.round((exampleRate * m * (1 - off / 100)) / 100) * 100)}</span>}
              <Button type="button" size="sm" variant="ghost" className="ml-auto text-red" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={16} aria-hidden /> ลบ</Button>
            </li>
          );
        })}
      </ul>
      {rows.length < max && (
        <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => {
          const biggest = Math.max(0, ...rows.map((r) => Number(r.months) || 0));
          setRows((rs) => [...rs, { key: next, months: String(Math.min(maxMonths, biggest + 1)), off: rs[rs.length - 1]?.off ?? "0" }]);
          setNext((x) => x + 1);
        }}><Plus size={16} aria-hidden /> เพิ่มแพ็ก</Button>
      )}
    </div>
  );
}
