"use client";

import { useRef, useState } from "react";
import { Check, Copy, ImagePlus, X } from "lucide-react";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { createClient } from "@/lib/supabase/client";
import { reportTransfer } from "@/actions/transfer";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";

/** copy a value (account number, amount, reference) with one tap */
export function CopyValue({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          window.prompt(label, value);
        }
      }}
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface-2"
      aria-label={`คัดลอก${label}`}
    >
      {done ? <Check size={16} className="text-green" aria-hidden /> : <Copy size={16} aria-hidden />}
      {done ? "คัดลอกแล้ว" : "คัดลอก"}
    </button>
  );
}

/** pick the slip (a picture or PDF), upload it to the payer's own folder, then tell the admin */
export function SlipForm({ userId, kind, refId }: { userId: string; kind: string; refId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setErr(null);
    if (file.size > (file.type === "application/pdf" ? 5 : 25) * 1024 * 1024) return setErr(file.type === "application/pdf" ? "ไฟล์ PDF ใหญ่เกิน 5 MB" : "รูปใหญ่เกินไป");
    setBusy(true);
    try {
      if (path) void createClient().storage.from("payment-slips").remove([path]).catch(() => {});
      if (file.type === "application/pdf") {
        setPath(await uploadToBucket("payment-slips", userId, file, "pdf"));
        setPreview(null);
      } else {
        const { blob, ext } = await compressImage(file, 1600, 0.85);
        setPath(await uploadToBucket("payment-slips", userId, blob, ext === "jpeg" ? "jpg" : ext));
        setPreview(URL.createObjectURL(blob));
      }
    } catch (e) {
      setErr(e instanceof Error ? `ส่งไฟล์ไม่สำเร็จ: ${e.message}` : "ส่งไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={reportTransfer} className="flex flex-col gap-3">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="ref_id" value={refId} />
      <input type="hidden" name="slip_path" value={path ?? ""} />
      <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-surface-2/50 p-2.5">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the picked slip
          <img src={preview} alt="สลิปที่เลือก" className="size-16 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-surface text-muted"><ImagePlus size={24} aria-hidden /></span>
        )}
        <span className="min-w-0 flex-1 text-sm">
          {path ? <span className="font-medium">แนบสลิปแล้ว</span> : <span className="text-muted">รูปสลิปจากแอปธนาคาร หรือ PDF</span>}
        </span>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "กำลังส่ง…" : path ? "เปลี่ยน" : "แนบสลิป"}
        </Button>
        {path && !busy && (
          <Button type="button" size="sm" variant="ghost" onClick={() => { void createClient().storage.from("payment-slips").remove([path]).catch(() => {}); setPath(null); setPreview(null); }} aria-label="เอาสลิปออก">
            <X size={16} aria-hidden />
          </Button>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-red">{err}</p>}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        หมายเหตุถึงแอดมิน (ไม่บังคับ)
        <input name="note" maxLength={300} placeholder="เช่น โอนจากบัญชีชื่อคุณแม่" className="h-11 rounded-[14px] border border-line bg-surface px-3.5 text-[16px] font-normal focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
      </label>
      <SubmitButton variant="key" size="lg" className="w-full" disabled={!path || busy} pendingText="กำลังส่ง…">
        แจ้งโอนแล้ว
      </SubmitButton>
    </form>
  );
}
