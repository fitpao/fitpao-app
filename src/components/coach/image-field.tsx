"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { compressImage, uploadToBucket } from "@/lib/upload";

/**
 * A cover or a logo (README 6.43): the picture is shrunk in the browser (which also drops where the photo was taken)
 * and goes to the uploader's own pic-staging folder; the form sends its path and the server publishes it.
 * `{name}_remove` = 1 takes the current picture off.
 */
export function ImageField({ userId, name, label, hint, current, wide = true, maxSide = 1600 }: {
  userId: string; name: string; label: string; hint?: string; current: string | null; wide?: boolean; maxSide?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(current);
  const [path, setPath] = useState("");
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = `img-${name}`;
  async function pick(file: File) {
    setErr(null);
    if (!/^image\//.test(file.type)) return setErr("เลือกไฟล์รูป (JPG หรือ PNG)");
    setBusy(true);
    try {
      const { blob, ext } = await compressImage(file, maxSide);
      if (!["jpg", "jpeg", "png", "webp"].includes(ext)) throw new Error("เบราว์เซอร์นี้อ่านรูปนี้ไม่ได้ ลองบันทึกเป็น JPG ก่อน");
      if (blob.size > 2 * 1024 * 1024) throw new Error("รูปใหญ่เกินไป ลองรูปที่เล็กลง");
      const p = await uploadToBucket("pic-staging", userId, blob, ext === "jpeg" ? "jpg" : ext);
      setPath(p); setPreview(URL.createObjectURL(blob)); setRemoved(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ ลองใหม่");
    } finally {
      setBusy(false);
    }
  }
  const shown = removed ? null : preview;
  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-l`} className="text-sm font-medium">{label}</span>
      <div
        role="img" aria-label={shown ? `${label}ตอนนี้` : `ยังไม่มี${label}`}
        className={`overflow-hidden rounded-2xl border border-line bg-surface-2 bg-cover bg-center ${wide ? "h-28 w-full" : "size-24"}`}
        style={shown ? { backgroundImage: `url(${shown})` } : undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => ref.current?.click()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium hover:bg-surface-2 disabled:opacity-60">
          <ImagePlus size={16} aria-hidden /> {busy ? "กำลังอัปโหลด…" : shown ? "เปลี่ยนรูป" : "เลือกรูป"}
        </button>
        {shown && <button type="button" onClick={() => { setRemoved(true); setPath(""); }} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm text-muted hover:bg-surface-2"><Trash2 size={14} aria-hidden /> เอาออก</button>}
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </div>
      <input ref={ref} id={id} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-labelledby={`${id}-l`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />
      <input type="hidden" name={name} value={path} />
      <input type="hidden" name={`${name}_remove`} value={removed ? "1" : ""} />
      {err && <p role="alert" className="text-sm text-red">{err}</p>}
    </div>
  );
}
