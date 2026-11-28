"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Plus, X } from "lucide-react";
import { addMedNote, saveBp, saveLab, saveMed } from "@/actions/athlete";
import { BP_CAT, bpCat, MARKERS, markersFor, refText, ROUTE_LABEL, status, type Marker, type MedEntry, type MedRoute, type Sex } from "@/lib/athlete";
import { uploadToBucket } from "@/lib/upload";
import { fileExtension } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";

const TONE_TEXT = { green: "text-green", yellow: "text-ink bg-yellow-soft", red: "text-red bg-red-soft" } as const;
const num = (v: string) => (v.trim() === "" ? null : Number(v));

// ---------------------------------------------------------------- blood test
export function LabForm({ userId, sex, today }: { userId: string; sex: Sex; today: string }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(today);
  const [labName, setLabName] = useState("");
  const [note, setNote] = useState("");
  const [vals, setVals] = useState<Partial<Record<Marker, string>>>({});
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const values: Partial<Record<Marker, number | null>> = {};
    for (const m of markersFor(sex)) {
      const v = num(vals[m] ?? "");
      if (v != null && !Number.isFinite(v)) return setError(`ค่า ${MARKERS[m].short} ไม่ใช่ตัวเลข`);
      if (v != null) values[m] = v;
    }
    if (!Object.keys(values).length) return setError("กรอกค่าอย่างน้อย 1 รายการ");
    setError(null);
    start(async () => {
      try {
        const file_path = file ? await uploadToBucket("medical-docs", userId, file, fileExtension(file)) : null;
        const res = await saveLab({ id: null, test_date: date, lab_name: labName, note, file_path, values });
        if (!res.ok) throw new Error(res.error);
        setVals({});
        setLabName("");
        setNote("");
        setFile(null);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <Label>
          วันที่ตรวจ
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
        </Label>
        <Label>
          สถานที่ตรวจ <span className="font-normal text-muted">(ไม่บังคับ)</span>
          <Input value={labName} onChange={(e) => setLabName(e.target.value)} maxLength={120} placeholder="เช่น รพ. / แล็บ" />
        </Label>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">ค่าที่ได้ <span className="font-normal text-muted">(กรอกเฉพาะที่มีในใบผล หน่วยตามที่แสดง)</span></legend>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {markersFor(sex).map((m) => {
            const v = num(vals[m] ?? "");
            const st = v != null && Number.isFinite(v) ? status(m, v, sex) : null;
            return (
              <label key={m} className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="flex items-baseline justify-between gap-1">
                  <span className="font-medium">{MARKERS[m].short}</span>
                  <span className="truncate text-xs text-muted">{MARKERS[m].unit}</span>
                </span>
                <Input
                  type="number" inputMode="decimal" step={MARKERS[m].step} min={0}
                  value={vals[m] ?? ""} onChange={(e) => setVals((x) => ({ ...x, [m]: e.target.value }))}
                  aria-describedby={`ref-${m}`}
                  className={`num ${st && st.tone !== "green" ? TONE_TEXT[st.tone] : ""}`}
                />
                <span id={`ref-${m}`} className="text-xs text-muted">ปกติ {refText(m, sex)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <Label>
        หมายเหตุ <span className="font-normal text-muted">(ไม่บังคับ)</span>
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="เช่น งดอาหาร 10 ชม. งดฝึก 48 ชม. ก่อนเจาะ" />
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileInput} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
          <Paperclip size={16} aria-hidden /> แนบใบผลตรวจ
        </Button>
        {file && (
          <span className="inline-flex items-center gap-1 text-sm">
            {file.name}
            <button type="button" onClick={() => setFile(null)} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="เอาไฟล์ออก"><X size={14} /></button>
          </span>
        )}
      </div>
      <FormError message={error} />
      <Button type="submit" className="self-start" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกผลเลือด"}</Button>
      <p className="text-xs text-muted">ช่วงปกติเป็นค่าอ้างอิงทั่วไปของผู้ใหญ่ ถ้าใบผลของแล็บระบุช่วงต่างออกไป ให้ยึดตามใบผลและแพทย์</p>
    </form>
  );
}

// ---------------------------------------------------------------- blood pressure
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
export function BpForm() {
  const router = useRouter();
  const [at, setAt] = useState(localNow);
  const [sys, setSys] = useState("");
  const [dia, setDia] = useState("");
  const [pulse, setPulse] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const s = num(sys), d = num(dia);
  const cat = s && d && s > d ? BP_CAT[bpCat(s, d)] : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveBp({ measured_at: new Date(at).toISOString(), sys: s ?? 0, dia: d ?? 0, pulse: num(pulse), note: "" });
      if (!res.ok) return setError(res.error);
      setSys("");
      setDia("");
      setPulse("");
      setAt(localNow());
      router.refresh();
    });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-4">
      <div className="grid grid-cols-3 gap-3">
        <Label>ตัวบน<Input type="number" inputMode="numeric" value={sys} onChange={(e) => setSys(e.target.value)} required className="num" /></Label>
        <Label>ตัวล่าง<Input type="number" inputMode="numeric" value={dia} onChange={(e) => setDia(e.target.value)} required className="num" /></Label>
        <Label>ชีพจร<Input type="number" inputMode="numeric" value={pulse} onChange={(e) => setPulse(e.target.value)} className="num" /></Label>
      </div>
      <Label>
        เวลาที่วัด
        <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required />
      </Label>
      {cat && (
        <p className={`rounded-md px-3 py-2 text-sm ${cat.tone === "green" ? "bg-green-soft text-green" : cat.tone === "red" ? "bg-red-soft text-red" : "bg-yellow-soft"}`}>
          {cat.label}{cat.advice ? ` · ${cat.advice}` : ""}
        </p>
      )}
      <FormError message={error} />
      <Button type="submit" size="sm" className="self-start" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกความดัน"}</Button>
      <p className="text-xs text-muted">วัดตอนเช้าหลังตื่น นั่งพัก 5 นาที ก่อนกาแฟและก่อนฝึก</p>
    </form>
  );
}

// ---------------------------------------------------------------- own prescriptions
export function MedForm({ med, today, onDone }: { med?: MedEntry; today: string; onDone?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: med?.name ?? "", dose: med?.dose ?? "", frequency: med?.frequency ?? "", route: (med?.route ?? "oral") as MedRoute,
    start_date: med?.start_date ?? today, end_date: med?.end_date ?? "", prescriber: med?.prescriber ?? "", note: med?.note ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveMed({ id: med?.id ?? null, ...f, end_date: f.end_date || null });
      if (!res.ok) return setError(res.error);
      if (!med) setF({ ...f, name: "", dose: "", frequency: "", prescriber: "", note: "", end_date: "" });
      router.refresh();
      onDone?.();
    });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label>ชื่อยา / ฮอร์โมน<Input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required placeholder="ตามฉลากหรือใบสั่งแพทย์" /></Label>
        <Label>ขนาดตามใบสั่ง<Input value={f.dose} onChange={(e) => set({ dose: e.target.value })} maxLength={120} placeholder="เช่น ตามใบสั่งแพทย์" /></Label>
        <Label>ความถี่<Input value={f.frequency} onChange={(e) => set({ frequency: e.target.value })} maxLength={120} placeholder="เช่น วันละครั้ง ก่อนอาหารเช้า" /></Label>
        <Label>
          วิธีใช้
          <Select value={f.route} onChange={(e) => set({ route: e.target.value as MedRoute })}>
            {(Object.keys(ROUTE_LABEL) as MedRoute[]).map((k) => <option key={k} value={k}>{ROUTE_LABEL[k]}</option>)}
          </Select>
        </Label>
        <Label>เริ่ม<Input type="date" value={f.start_date} onChange={(e) => set({ start_date: e.target.value })} required /></Label>
        <Label>หยุด <span className="font-normal text-muted">(ถ้ายังใช้อยู่ เว้นว่าง)</span><Input type="date" value={f.end_date} onChange={(e) => set({ end_date: e.target.value })} /></Label>
        <Label>แพทย์ / สถานพยาบาลที่สั่ง<Input value={f.prescriber} onChange={(e) => set({ prescriber: e.target.value })} maxLength={120} /></Label>
        <Label>หมายเหตุ<Input value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} placeholder="เช่น นัดติดตามผลเลือดทุก 8 สัปดาห์" /></Label>
      </div>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? "กำลังบันทึก…" : med ? "บันทึกการแก้ไข" : <><Plus size={16} aria-hidden /> เพิ่มรายการ</>}</Button>
        {onDone && <Button type="button" size="sm" variant="ghost" onClick={onDone}>ยกเลิก</Button>}
      </div>
    </form>
  );
}

export function MedEditToggle({ med, today }: { med: MedEntry; today: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>แก้ไข</Button>;
  return <div className="w-full rounded-md border border-line bg-surface-2 p-3"><MedForm med={med} today={today} onDone={() => setOpen(false)} /></div>;
}

// ---------------------------------------------------------------- comments on an entry
export function MedNoteForm({ medId, coachView, asked }: { medId: string; coachView: boolean; asked: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await addMedNote({ med_id: medId, body, ask });
      if (!res.ok) return setError(res.error);
      setBody("");
      setAsk(false);
      router.refresh();
    });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Textarea
        value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} required className="min-h-16 text-sm"
        placeholder={coachView ? "คอมเมนต์ถึงลูกค้า เช่น ผลเลือดที่ควรนำไปให้แพทย์ผู้สั่งยาดู" : asked ? "ตอบโค้ช เช่น นัดแพทย์แล้ว" : "ตอบหรือแจ้งโค้ช"}
        aria-label="ข้อความ"
      />
      {coachView && (
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} className="size-4 accent-[var(--brand)]" />
          ขอให้ลูกค้าตรวจสอบกับแพทย์ผู้สั่งยา
        </label>
      )}
      <FormError message={error} />
      <Button type="submit" size="sm" variant={!coachView && asked ? "primary" : "secondary"} className="self-start" disabled={busy || !body.trim()}>
        {busy ? "กำลังส่ง…" : coachView ? "ส่งคอมเมนต์" : "ส่งถึงโค้ช"}
      </Button>
    </form>
  );
}
