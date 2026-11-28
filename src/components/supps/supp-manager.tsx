"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Ban, Plus } from "lucide-react";
import { addSupplement } from "@/actions/supplements";
import { isRestricted, restrictedMessage, SUPP_DAYS, SUPP_LIBRARY, suppWarnings, TIMING, TIMING_ORDER, type HealthContext, type SuppDays, type SuppTiming } from "@/lib/supps";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select } from "@/components/ui/field";

/** Coach adds an over-the-counter supplement; drug/hormone names are blocked and health-history conflicts are shown as you type */
/** onsite: a trainer at the gym (no chat with the client: the notice goes to their notifications) */
export function SuppAddForm({ clientId, health, athleteOn, onsite = false }: { clientId: string; health: HealthContext | null; athleteOn: boolean; onsite?: boolean }) {
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [timing, setTiming] = useState<SuppTiming>("meal");
  const [days, setDays] = useState<SuppDays>("daily");
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const blocked = isRestricted(name, dose, note);
  const warnings = blocked ? [] : suppWarnings(name, health);

  function pick(v: string) {
    setName(v);
    const lib = SUPP_LIBRARY.find((s) => s.name === v);
    if (lib) {
      setDose(lib.dose);
      setTiming(lib.timing);
      setDays(lib.days);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(null);
    start(async () => {
      const res = await addSupplement({ client_id: clientId, name, dose, timing, days, note, notify });
      if (!res.ok) return setError(res.error);
      setSaved(`เพิ่ม ${name} แล้ว`);
      setName("");
      setDose("");
      setNote("");
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-4">
      <datalist id="supp-library">
        {SUPP_LIBRARY.map((s) => <option key={s.name} value={s.name} />)}
      </datalist>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label hint="เลือกจากรายการ หรือพิมพ์ชื่อเอง">
          ชื่ออาหารเสริม
          <Input list="supp-library" value={name} onChange={(e) => pick(e.target.value)} maxLength={80} required placeholder="เช่น Creatine Monohydrate" />
        </Label>
        <Label hint="ตามฉลาก เช่น 5 g, 1 สกู๊ป">
          ขนาดที่ทาน
          <Input value={dose} onChange={(e) => setDose(e.target.value)} maxLength={60} required />
        </Label>
        <Label>
          เวลา
          <Select value={timing} onChange={(e) => setTiming(e.target.value as SuppTiming)}>
            {TIMING_ORDER.map((t) => <option key={t} value={t}>{TIMING[t]}</option>)}
          </Select>
        </Label>
        <Label>
          วันที่ทาน
          <Select value={days} onChange={(e) => setDays(e.target.value as SuppDays)}>
            {(Object.keys(SUPP_DAYS) as SuppDays[]).map((d) => <option key={d} value={d}>{SUPP_DAYS[d]}</option>)}
          </Select>
        </Label>
      </div>
      <Label>
        หมายเหตุถึงลูกค้า <span className="font-normal text-muted">(ไม่บังคับ)</span>
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="เช่น ผสมน้ำ 250 ml ภายใน 1 ชม.หลังฝึก" />
      </Label>

      {blocked && (
        <p role="alert" className="flex gap-2 rounded-md bg-red-soft px-3 py-2.5 text-sm text-red">
          <Ban size={18} className="mt-0.5 shrink-0" aria-hidden /> {restrictedMessage(athleteOn)}
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md bg-yellow-soft px-3 py-2.5 text-sm">
          {warnings.map((w) => (
            <li key={w} className="flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {w}</li>
          ))}
        </ul>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-4 accent-[var(--brand)]" />
        {onsite ? "แจ้งลูกค้า" : "แจ้งลูกค้าทางแชท"}
      </label>
      <FormError message={error} />
      {saved && <p role="status" className="text-sm text-green">{saved}</p>}
      <Button type="submit" size="sm" className="self-start" disabled={busy || blocked || !name.trim() || !dose.trim()}>
        <Plus size={16} aria-hidden /> {busy ? "กำลังเพิ่ม…" : "เพิ่มอาหารเสริม"}
      </Button>
    </form>
  );
}
