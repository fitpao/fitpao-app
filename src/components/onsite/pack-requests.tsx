"use client";

import { useActionState, useState } from "react";
import { CalendarPlus, FileText, Hourglass, Trash2, Undo2 } from "lucide-react";
import { requestPackExtension, requestPackRefund, withdrawPackRequest } from "@/actions/pack-requests";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { createClient } from "@/lib/supabase/client";
import { EXTEND_MAX_DAYS, EXTEND_REASONS, MAX_REQUEST_FILES } from "@/lib/pack-requests";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

type Doc = { name: string; path: string };

/** a doctor's note: straight from the browser to the private medical-docs bucket, in the client's own folder */
function MedicalFiles({ userId, value, onChange }: { userId: string; value: Doc[]; onChange: (v: Doc[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setErr(null);
    const out = [...value];
    for (const f of Array.from(list).slice(0, MAX_REQUEST_FILES - value.length)) {
      try {
        const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
        if (pdf && f.size > 5 * 1024 * 1024) { setErr("PDF ใหญ่เกิน 5 MB"); continue; }
        if (!pdf && !f.type.startsWith("image/")) { setErr("แนบได้เฉพาะรูปหรือ PDF"); continue; }
        const path = pdf ? await uploadToBucket("medical-docs", userId, f, "pdf") : await (async () => { const { blob, ext } = await compressImage(f, 1800); return uploadToBucket("medical-docs", userId, blob, ext === "jpeg" ? "jpg" : ext); })();
        out.push({ name: f.name.slice(0, 120), path });
      } catch (e) {
        setErr(e instanceof Error ? `อัปโหลดไม่สำเร็จ: ${e.message}` : "อัปโหลดไม่สำเร็จ ลองใหม่");
      }
    }
    onChange(out);
    setBusy(false);
  };
  const drop = (d: Doc) => {
    onChange(value.filter((x) => x.path !== d.path));
    void createClient().storage.from("medical-docs").remove([d.path]).catch(() => {});
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">ใบรับรองแพทย์ (ถ้ามี รูปหรือ PDF ไม่เกิน {MAX_REQUEST_FILES} ไฟล์)</span>
      {value.map((d) => (
        <p key={d.path} className="flex items-center gap-2 text-sm"><FileText size={15} aria-hidden /> <span className="min-w-0 flex-1 truncate">{d.name}</span>
          <button type="button" className="text-red" aria-label={`ลบ ${d.name}`} onClick={() => drop(d)}><Trash2 size={15} /></button></p>
      ))}
      {value.length < MAX_REQUEST_FILES && (
        <input type="file" accept="image/*,application/pdf" multiple disabled={busy} aria-label="แนบใบรับรองแพทย์" className="text-sm"
          onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      )}
      {busy && <span className="text-xs text-muted">กำลังอัปโหลด…</span>}
      <FormError message={err} />
      <span className="text-xs text-muted">เห็นเฉพาะแอดมินที่ตรวจคำร้อง (ทุกครั้งที่เปิดมีบันทึก) เทรนเนอร์ไม่เห็นเหตุผลหรือไฟล์ เห็นแค่วันหมดอายุใหม่</span>
    </div>
  );
}

function ExtendForm({ packId, userId, onClose }: { packId: string; userId: string; onClose: () => void }) {
  const [state, action] = useActionState(requestPackExtension, null);
  const [reason, setReason] = useState("sick");
  const [days, setDays] = useState("14");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<Doc[]>([]);
  if (state?.ok) return <p role="status" className="rounded-md bg-green-soft px-3 py-2 text-sm">ส่งคำร้องแล้ว แอดมินจะแจ้งผลในแอป</p>;
  return (
    <form action={action} aria-label="ขอขยายเวลาแพ็ก" className="flex flex-col gap-3 rounded-[14px] border border-line p-3">
      <input type="hidden" name="pack_id" value={packId} />
      <input type="hidden" name="files" value={JSON.stringify(files)} />
      <div className="grid grid-cols-2 gap-3">
        <Label>เหตุผล<Select name="reason" value={reason} onChange={(e) => setReason(e.target.value)}>{Object.entries(EXTEND_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Label>
        <Label hint={`1–${EXTEND_MAX_DAYS} วัน`}>ขอเพิ่ม (วัน)<Input name="days" type="number" inputMode="numeric" min={1} max={EXTEND_MAX_DAYS} value={days} onChange={(e) => setDays(e.target.value)} required className="num" /></Label>
      </div>
      <Label hint="เช่น เป็นไข้หวัดใหญ่ หมอให้พัก 2 สัปดาห์">เล่าให้แอดมินทราบ<Textarea name="note" rows={2} minLength={5} maxLength={500} required value={note} onChange={(e) => setNote(e.target.value)} /></Label>
      <MedicalFiles userId={userId} value={files} onChange={setFiles} />
      <FormError message={state && !state.ok ? state.error : undefined} />
      <div className="flex gap-2">
        <SubmitButton size="sm">ส่งคำร้อง</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>ยกเลิก</Button>
      </div>
    </form>
  );
}

export interface PackRequestView { id: string; kind: "extend" | "refund"; status: string; days: number | null; granted_days: number | null; decision_note: string | null }

/**
 * Under a pack on เทรนที่ยิม (client): ask for more time (illness, injury), or change your mind within the days the
 * admin set and get it all back if nothing was used (README 6.35). One waiting request per pack.
 */
export function PackRequests({ packId, userId, pending, last, extendable, refund }: {
  packId: string; userId: string; pending: PackRequestView | null; last: PackRequestView | null; extendable: boolean;
  /** offered while the client may still change their mind: until when (shown) and how much comes back */
  refund: { until: string; amount: string } | null;
}) {
  const [open, setOpen] = useState(false);
  if (pending) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-2 rounded-md bg-yellow-soft px-3 py-2 text-sm">
        <Hourglass size={15} aria-hidden />
        <span className="min-w-0 flex-1">{pending.kind === "extend" ? `ขอขยายเวลา ${pending.days} วัน รอแอดมินตรวจ` : "ขอคืนเงิน รอแอดมินคืนเข้าช่องทางที่จ่าย (แพ็กนี้จองไม่ได้ระหว่างนี้)"}</span>
        <form action={withdrawPackRequest}><input type="hidden" name="request_id" value={pending.id} /><button type="submit" className="font-medium text-red hover:underline">ยกเลิกคำร้อง</button></form>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {last && last.status === "rejected" && <p className="rounded-md bg-red-soft px-3 py-2 text-sm">คำร้องล่าสุดไม่ได้รับอนุมัติ{last.decision_note ? `: ${last.decision_note}` : ""}</p>}
      {open ? <ExtendForm packId={packId} userId={userId} onClose={() => setOpen(false)} /> : (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {extendable && <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline"><CalendarPlus size={15} aria-hidden /> ป่วย/บาดเจ็บ ขอขยายเวลา</button>}
          {refund && (
            <form action={requestPackRefund}>
              <input type="hidden" name="pack_id" value={packId} />
              <ConfirmButton message={`ยกเลิกแพ็กนี้และขอคืนเงิน ${refund.amount}? นัดที่จองไว้จะถูกยกเลิก`} className="inline-flex items-center gap-1 font-medium text-red hover:underline">
                <Undo2 size={15} aria-hidden /> เปลี่ยนใจ ขอคืนเงิน (ถึง {refund.until})
              </ConfirmButton>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
