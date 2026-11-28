"use client";

import { useActionState, useState } from "react";
import { Plus, TrendingUp } from "lucide-react";
import { requestOnlinePriceChange, requestPriceChange } from "@/actions/coach";
import { DocField, type DocValue } from "@/components/coach/doc-field";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

const MAX_FILES = 5; // MAX_PRICE_FILES in lib/pricing (kept here so the client bundle stays small)
const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;

/**
 * why + the proof (pictures/PDF up to 5 straight to the trainer's private folder, and/or a link): both price forms.
 * The fields are controlled so what the trainer typed stays after the server answers with an error (React resets
 * uncontrolled fields when a form action finishes).
 */
export function ProofFields({ userId }: { userId: string }) {
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const [files, setFiles] = useState<(DocValue | null)[]>([null]);
  const [keys, setKeys] = useState([0]);
  const proof = files.filter((f): f is DocValue => !!f).map((f, i) => ({ name: (f.name ?? `หลักฐาน ${i + 1}`).slice(0, 120), path: f.path }));
  return (
    <>
      <Label hint="แอดมินเห็น เช่น สอนที่ยิม X ราคา 1,500/ครั้งมา 2 ปี, รับลูกค้าออนไลน์เดือนละ 4,000 มา 1 ปี, ได้ใบ ISSA Nutritionist เพิ่ม">
        เหตุผล
        <Textarea name="reason" rows={3} minLength={10} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} />
      </Label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">หลักฐาน (รูปหรือ PDF ไม่เกิน {MAX_FILES} ไฟล์)</span>
        {files.map((_, i) => (
          <DocField key={keys[i]} userId={userId} name={`proof_${keys[i]}`} label={`หลักฐานที่ ${i + 1}`} hint="ใบเสร็จ/ตารางราคาเดิม รูปผลงาน หรือใบรับรอง (ปิดชื่อลูกค้าก่อนส่ง)"
            onChange={(v) => setFiles((f) => f.map((x, j) => (j === i ? v : x)))} />
        ))}
        {files.length < MAX_FILES && (
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => { setFiles((f) => [...f, null]); setKeys((k) => [...k, Math.max(...k) + 1]); }}>
            <Plus size={16} aria-hidden /> เพิ่มไฟล์
          </Button>
        )}
        <input type="hidden" name="files" value={JSON.stringify(proof)} />
      </div>
      <Label hint="ไม่บังคับถ้าแนบไฟล์แล้ว: เพจหรือเว็บที่เห็นราคาเดิม/ผลงาน">
        ลิงก์
        <Input name="link" type="url" inputMode="url" placeholder="https://" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} />
      </Label>
    </>
  );
}

function Opener({ label, hint, onOpen }: { label: string; hint: string; onOpen: () => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Button type="button" variant="secondary" size="sm" className="self-start" onClick={onOpen}><TrendingUp size={16} aria-hidden /> {label}</Button>
      <p className="text-xs text-muted">{hint}</p>
    </div>
  );
}

/**
 * ขอปรับราคาเทรนที่ยิม (README 6.30): a higher session and trial price with why and the proof. The server checks the
 * floor (the standard price of the rank) and the cap, and again when the admin approves.
 */
export function PriceAskForm({ userId, rankLabel, floor, current, monthly }: {
  userId: string; rankLabel: string; floor: { rate: number; trial: number; max: number }; current: { rate: number; trial: number };
  /** เหมารายเดือน (README 6.34): the rank's standard a month, the cap and the price now; absent when monthly plans are off */
  monthly?: { floor: number; max: number; current: number } | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(requestPriceChange, null);
  const [rate, setRate] = useState(String(Math.max(current.rate, floor.rate) / 100));
  const [trial, setTrial] = useState(String(Math.max(current.trial, floor.trial) / 100));
  const [month, setMonth] = useState(monthly ? String(Math.max(monthly.current, monthly.floor) / 100) : "");
  if (!open) return <Opener label="ขอปรับราคาเทรนที่ยิม" hint="มีราคาเดิมที่ที่อื่น ผลงาน หรือใบรับรองเพิ่ม? ขออัปค่าตัวได้ แอดมินดูหลักฐานแล้วอนุมัติ" onOpen={() => setOpen(true)} />;
  return (
    <form action={action} aria-label="ขอปรับราคาเทรนที่ยิม" className="flex flex-col gap-3 rounded-[12px] border border-line p-3">
      <p className="text-sm">ราคาต่อครั้งใช้ทั้งที่ยิมและนอกสถานที่ (ค่าเดินทางตั้งเองแยก) <Badge>ราคากลางระดับ {rankLabel} {baht(floor.rate)}/ครั้ง</Badge></p>
      <div className="grid grid-cols-2 gap-3">
        <Label hint={`ไม่ต่ำกว่า ${baht(floor.rate)} · สูงสุด ${baht(floor.max)}`}>
          ราคาต่อครั้ง (บาท)
          <Input name="rate" type="number" inputMode="numeric" min={floor.rate / 100} max={floor.max / 100} value={rate} onChange={(e) => setRate(e.target.value)} required className="num" />
        </Label>
        <Label hint={`ไม่ต่ำกว่า ${baht(floor.trial)}`}>
          ทดลองครั้งแรก (บาท)
          <Input name="trial" type="number" inputMode="numeric" min={floor.trial / 100} max={floor.max / 100} value={trial} onChange={(e) => setTrial(e.target.value)} required className="num" />
        </Label>
        {monthly && (
          <div className="col-span-2"><Label hint={`เฉพาะที่ยิม เทรนได้ทุกวัน วันละ 1 ครั้ง · ไม่ต่ำกว่า ${baht(monthly.floor)} · สูงสุด ${baht(monthly.max)} · ไม่เปลี่ยนก็ปล่อยไว้`}>
            เหมารายเดือน (บาท/เดือน)
            <Input name="monthly" type="number" inputMode="numeric" min={monthly.floor / 100} max={monthly.max / 100} value={month} onChange={(e) => setMonth(e.target.value)} className="num" />
          </Label></div>
        )}
      </div>
      <ProofFields userId={userId} />
      <FormError message={state && !state.ok ? state.error : undefined} />
      <div className="flex gap-2">
        <SubmitButton size="sm">ส่งให้แอดมินอนุมัติ</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>ยกเลิก</Button>
      </div>
    </form>
  );
}

export interface OnlineRow { id: string; name: string; months: number; athlete: boolean; standard: number; current: number }

/**
 * ขอปรับราคาเทรนออนไลน์ (README 6.31): the coach's own price per package, each not below the package price (ราคากลาง)
 * nor above 5 times it; only the packages changed are sent. Approved, the coach's clients pay it.
 */
export function OnlinePriceAskForm({ userId, rows, maxTimes }: { userId: string; rows: OnlineRow[]; maxTimes: number }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(requestOnlinePriceChange, null);
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, String(r.current / 100)])));
  if (!open) return <Opener label="ขอปรับราคาเทรนออนไลน์" hint="ตั้งราคาแพ็กเกจของคุณเองได้ ไม่ต่ำกว่าราคากลาง แอดมินดูหลักฐานแล้วอนุมัติ" onOpen={() => setOpen(true)} />;
  return (
    <form action={action} aria-label="ขอปรับราคาเทรนออนไลน์" className="flex flex-col gap-3 rounded-[12px] border border-line p-3">
      <p className="text-sm">ใส่ราคาใหม่เฉพาะแพ็กที่ต้องการเปลี่ยน (บาท) อนุมัติแล้วลูกค้าของคุณเห็นและจ่ายราคานี้ราคาเดียว ตั้งแต่ซื้อหรือต่ออายุครั้งถัดไป</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <Label key={r.id} hint={`ราคากลาง ${baht(r.standard)} · สูงสุด ${baht(r.standard * maxTimes)}`}>
            <span className="flex items-center gap-1.5">{r.name}{r.athlete && <Badge tone="blue">นักกีฬา</Badge>}</span>
            <Input name={`price_${r.id}`} type="number" inputMode="numeric" min={r.standard / 100} max={(r.standard * maxTimes) / 100} value={prices[r.id] ?? ""} onChange={(e) => setPrices((x) => ({ ...x, [r.id]: e.target.value }))} className="num" aria-label={`ราคาใหม่ ${r.name} (บาท)`} />
          </Label>
        ))}
      </div>
      <ProofFields userId={userId} />
      <FormError message={state && !state.ok ? state.error : undefined} />
      <div className="flex gap-2">
        <SubmitButton size="sm">ส่งให้แอดมินอนุมัติ</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>ยกเลิก</Button>
      </div>
    </form>
  );
}
