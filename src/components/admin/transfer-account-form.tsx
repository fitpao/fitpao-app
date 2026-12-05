"use client";

import { useState } from "react";
import jsQR from "jsqr";
import { CheckCircle2, ImagePlus, Loader2, TriangleAlert } from "lucide-react";
import { uploadToBucket } from "@/lib/upload";
import { isThaiQr } from "@/lib/transfer";
import { adminSaveTransferAccount } from "@/actions/transfer";
import { Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

/** read the QR in a picture (the bank app's "receive money" QR); null when there is none that reads */
async function readQr(file: File): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
  } catch {
    return null;
  }
}

/** the account people pay to: bank, number, name, and its QR (keep, a new picture, or none) */
export function TransferAccountForm({ bank, accountNo, accountName, hasQr }: { bank: string; accountNo: string; accountName: string; hasQr: boolean }) {
  const [qr, setQr] = useState<"keep" | "new" | "none">(hasQr ? "keep" : "none");
  const [path, setPath] = useState("");
  const [payload, setPayload] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError("รูป QR ต้องเป็น png, jpg หรือ webp");
    if (file.size > 2 * 1024 * 1024) return setError("รูป QR ใหญ่เกิน 2 MB");
    setBusy(true);
    try {
      const text = await readQr(file);
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const p = await uploadToBucket("pay-info", "qr", file, ext);
      setPath(p);
      setPayload(isThaiQr(text) ? text : "");
      setPreview(URL.createObjectURL(file));
      setQr("new");
    } catch (e) {
      setError(e instanceof Error ? `อัปโหลดไม่สำเร็จ: ${e.message}` : "อัปโหลดไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={adminSaveTransferAccount} className="flex flex-col gap-4">
      <input type="hidden" name="back" value="/admin/transfers" />
      <input type="hidden" name="qr" value={qr} />
      <input type="hidden" name="qr_path" value={path} />
      <input type="hidden" name="qr_payload" value={payload} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5"><Label htmlFor="ta-bank">ธนาคาร</Label><Input id="ta-bank" name="bank" defaultValue={bank} required maxLength={80} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ta-no">เลขบัญชี</Label><Input id="ta-no" name="account_no" defaultValue={accountNo} required inputMode="numeric" pattern="[0-9\- ]{10,20}" className="num" /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ta-name">ชื่อบัญชี</Label><Input id="ta-name" name="account_name" defaultValue={accountName} required maxLength={120} /></div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">คิวอาร์รับเงิน</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
          {hasQr && <label className="flex items-center gap-2"><input type="radio" name="qr-choice" checked={qr === "keep"} onChange={() => setQr("keep")} /> ใช้รูปเดิม</label>}
          <label className="flex items-center gap-2"><input type="radio" name="qr-choice" checked={qr === "new"} onChange={() => setQr("new")} /> อัปโหลดรูปใหม่</label>
          <label className="flex items-center gap-2"><input type="radio" name="qr-choice" checked={qr === "none"} onChange={() => setQr("none")} /> ไม่แสดง QR (เลขบัญชีอย่างเดียว)</label>
        </div>
        {qr === "new" && (
          <div className="mt-1 flex flex-wrap items-start gap-4">
            <label className="flex h-28 w-40 cursor-pointer flex-col items-center justify-center gap-1 rounded-[14px] border-2 border-dashed border-[#cfc3ee] bg-surface text-center text-sm text-brand-ink hover:bg-surface-2">
              {busy ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <ImagePlus size={22} aria-hidden />}
              {busy ? "กำลังอัปโหลด…" : "เลือกรูป QR"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {preview && (
              <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
                <img src={preview} alt="QR ที่เลือก" className="h-28 w-auto rounded-[10px] border border-line" />
                {payload ? (
                  <p className="flex max-w-56 items-start gap-1.5 text-sm text-green"><CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> อ่าน QR ได้ ลูกค้าจะได้ QR ที่มียอดเงินขึ้นให้เอง</p>
                ) : (
                  <p className="flex max-w-56 items-start gap-1.5 text-sm text-ink"><TriangleAlert size={16} className="mt-0.5 shrink-0 text-yellow" aria-hidden /> อ่าน QR ในรูปไม่ได้ ลูกค้าจะเห็นรูปนี้และใส่ยอดเอง</p>
                )}
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        <p className="text-[13px] text-muted">เปลี่ยนเลขบัญชีต้องเปลี่ยน QR ด้วย (หรือเลือกไม่แสดง QR) เพื่อไม่ให้เงินเข้าบัญชีเก่า</p>
      </fieldset>
      <SubmitButton className="self-start" disabled={busy || (qr === "new" && !path)}>บันทึกบัญชีรับเงิน</SubmitButton>
    </form>
  );
}
