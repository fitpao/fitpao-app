"use client";

import { useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { Check, Copy, Download, ImagePlus, Loader2, RefreshCw } from "lucide-react";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { SubmitButton } from "@/components/ui/submit-button";
import { submitTransferSlip } from "@/actions/transfer";

/** a value with a copy button (account number, amount) — copies the digits only */
export function CopyValue({ label, value, copy, big }: { label: string; value: string; copy: string; big?: boolean }) {
  const [done, setDone] = useState(false);
  async function go() {
    try {
      await navigator.clipboard.writeText(copy);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      window.prompt(`คัดลอก${label}`, copy);
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-[13px] text-muted">{label}</p>
        <p className={`num font-semibold tracking-wide ${big ? "text-2xl" : "text-lg"}`}>{value}</p>
      </div>
      <button type="button" onClick={go} aria-label={`คัดลอก${label}`}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-medium text-brand-ink hover:bg-surface-2">
        {done ? <Check size={16} className="text-green" aria-hidden /> : <Copy size={16} aria-hidden />}
        {done ? "คัดลอกแล้ว" : "คัดลอก"}
      </button>
    </div>
  );
}

/** save the QR (with its amount) as a picture, to open in the bank app from the photos — scanning your own screen isn't possible */
export function SaveQrButton({ payload, amountText, code }: { payload: string; amountText: string; code: string }) {
  function save() {
    const qr = qrcode(0, "M");
    qr.addData(payload);
    qr.make();
    const n = qr.getModuleCount();
    const cell = 12, pad = 48, top = 40, foot = 120;
    const size = n * cell + pad * 2;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size + top + foot;
    const g = c.getContext("2d")!;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#000000";
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(pad + col * cell, top + pad + r * cell, cell, cell);
    g.textAlign = "center";
    g.fillStyle = "#3c1f8f";
    g.font = "700 44px Barlow, Kanit, sans-serif";
    g.fillText(`฿${amountText}`, c.width / 2, size + top + 52);
    g.fillStyle = "#6b6584";
    g.font = "400 26px Barlow, Kanit, sans-serif";
    g.fillText(`FitPao · ${code}`, c.width / 2, size + top + 96);
    c.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fitpao-${code}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, "image/png");
  }
  return (
    <button type="button" onClick={save}
      className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-brand-ink hover:bg-surface-2">
      <Download size={16} aria-hidden /> บันทึกรูป QR
    </button>
  );
}

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";

/** pick the slip → it uploads to the payer's own folder right away → send. The server checks the file again. */
export function SlipForm({ userId, targetId, again }: { userId: string; targetId: string; again?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      setError("เลือกรูปสลิป (jpg, png, webp หรือ heic)");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("รูปใหญ่เกิน 10 MB");
      return;
    }
    setBusy(true);
    try {
      // big photos are made smaller (still sharp enough to read); a slip saved from the bank app is usually small already
      const { blob, ext } = await compressImage(file, 2000, 0.9);
      const e = ext === "jpeg" ? "jpg" : ext === "heif" ? "heic" : ext;
      if (!["jpg", "png", "webp", "heic"].includes(e)) throw new Error("ไฟล์นี้ไม่ใช่รูปที่รองรับ");
      const p = await uploadToBucket("pay-slips", userId, blob, e);
      setPath(p);
      setPreview(URL.createObjectURL(blob));
    } catch (err) {
      setError(err instanceof Error && err.message ? `อัปโหลดไม่สำเร็จ: ${err.message}` : "อัปโหลดไม่สำเร็จ ลองอีกครั้ง");
      setPath("");
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={submitTransferSlip} className="flex flex-col gap-4">
      <input type="hidden" name="target_id" value={targetId} />
      <input type="hidden" name="slip_path" value={path} />
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" id="slip-file" onChange={(e) => pick(e.target.files?.[0])} />

      {preview ? (
        <div className="flex items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
          <img src={preview} alt="สลิปที่เลือก" className="h-40 w-auto max-w-[45%] rounded-[12px] border border-line object-contain bg-surface-2" />
          <div className="flex flex-col gap-2 pt-1">
            <p className="flex items-center gap-1.5 text-[15px] font-semibold text-green"><Check size={18} aria-hidden /> แนบรูปแล้ว</p>
            <button type="button" onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink">
              <RefreshCw size={15} aria-hidden /> เปลี่ยนรูป
            </button>
          </div>
        </div>
      ) : (
        <label htmlFor="slip-file"
          className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-[16px] border-2 border-dashed border-[#cfc3ee] bg-brand-soft/40 px-4 py-6 text-center hover:bg-brand-soft/70">
          {busy ? <Loader2 size={30} className="animate-spin text-brand" aria-hidden /> : <ImagePlus size={30} className="text-brand" aria-hidden />}
          <span className="text-[15px] font-semibold text-brand-ink">{busy ? "กำลังอัปโหลด…" : again ? "แนบสลิปใหม่" : "แตะเพื่อแนบรูปสลิป"}</span>
          <span className="text-[13px] text-muted">รูปจากแอปธนาคาร หรือภาพหน้าจอ · ไม่เกิน 10 MB</span>
        </label>
      )}
      {error && <p role="alert" className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span>เวลาที่โอน <span className="font-normal text-muted">(ไม่บังคับ)</span></span>
          <input type="datetime-local" name="transferred_at" className="h-11 rounded-[12px] border border-line bg-surface px-3 text-[15px]" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span>หมายเหตุ <span className="font-normal text-muted">(ไม่บังคับ)</span></span>
          <input name="note" maxLength={300} placeholder="เช่น โอนจากบัญชีคุณแม่" className="h-11 rounded-[12px] border border-line bg-surface px-3 text-[15px]" />
        </label>
      </div>

      <SubmitButton variant="key" size="lg" className="w-full" disabled={!path || busy} pendingText="กำลังส่ง…">
        ส่งสลิปให้ตรวจ
      </SubmitButton>
    </form>
  );
}
