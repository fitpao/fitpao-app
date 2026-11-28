"use client";

import { useState, useTransition } from "react";
import { CopyPlus } from "lucide-react";
import { copyWeek } from "@/actions/monitor";
import { PROGRESSION, type Progression } from "@/lib/monitor";
import { addDays, formatThaiDate } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select } from "@/components/ui/field";

export interface WeekOption { mon: string; title: string; days: number }

/** Copy a planned week forward with a progression; the database keeps any day the client already logged */
export function CopyWeekForm({ clientId, sources, targets, suggestTitle }: { clientId: string; sources: WeekOption[]; targets: string[]; suggestTitle: Record<string, string> }) {
  const [from, setFrom] = useState(sources[0]?.mon ?? "");
  const [to, setTo] = useState(targets.find((t) => t > (sources[0]?.mon ?? "")) ?? "");
  const [progression, setProgression] = useState<Progression>("plus");
  const [title, setTitle] = useState(suggestTitle[sources[0]?.mon ?? ""] ?? "");
  const [notes, setNotes] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const range = (mon: string) => `${formatThaiDate(mon)} – ${formatThaiDate(addDays(mon, 6))}`;

  if (!sources.length) return <p className="text-sm text-muted">ยังไม่มีสัปดาห์ที่มีโปรแกรมให้คัดลอก</p>;
  const validTargets = targets.filter((t) => t > from);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    start(async () => {
      const res = await copyWeek({ client_id: clientId, from, to, progression, title, notes, notify });
      if (!res.ok) return setError(res.error);
      setDone(`จัดสัปดาห์ ${range(to)} แล้ว`);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label>
          คัดลอกจาก
          <Select value={from} onChange={(e) => { setFrom(e.target.value); setTitle(suggestTitle[e.target.value] ?? title); if (to <= e.target.value) setTo(targets.find((t) => t > e.target.value) ?? ""); }}>
            {sources.map((s) => <option key={s.mon} value={s.mon}>{range(s.mon)} · {s.title} ({s.days} วันฝึก)</option>)}
          </Select>
        </Label>
        <Label>
          ไปที่สัปดาห์
          <Select value={to} onChange={(e) => setTo(e.target.value)} required>
            {validTargets.map((t) => <option key={t} value={t}>{range(t)}</option>)}
          </Select>
        </Label>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm font-medium">น้ำหนักสัปดาห์ใหม่</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(Object.keys(PROGRESSION) as Progression[]).map((p) => (
            <label key={p} className={`flex cursor-pointer flex-col rounded-md border px-3 py-2 text-sm ${progression === p ? "border-brand bg-brand-soft" : "border-line bg-surface"}`}>
              <span className="flex items-center gap-2 font-medium">
                <input type="radio" name="progression" value={p} checked={progression === p} onChange={() => setProgression(p)} className="accent-[var(--brand)]" />
                {PROGRESSION[p].label}
              </span>
              <span className="text-xs text-muted">{PROGRESSION[p].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label>ชื่อโปรแกรม<Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /></Label>
        <Label>หมายเหตุถึงลูกค้า<Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="เช่น ถ้าทำไม่ครบเรปให้คงน้ำหนักเดิม" /></Label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-4 accent-[var(--brand)]" /> แจ้งลูกค้าทางแชท
      </label>
      <p className="text-xs text-muted">วันที่ลูกค้าบันทึกไปแล้วในสัปดาห์ปลายทางจะเก็บไว้ วันอื่นที่จัดไว้จะถูกแทนที่</p>
      <FormError message={error} />
      {done && <p role="status" className="text-sm text-green">{done}</p>}
      <Button type="submit" size="sm" className="self-start" disabled={busy || !to || !title.trim()}>
        <CopyPlus size={16} aria-hidden /> {busy ? "กำลังจัด…" : "คัดลอกสัปดาห์"}
      </Button>
    </form>
  );
}
