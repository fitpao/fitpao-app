"use client";

// The account's profile picture (README 6.54): pick a photo → cropped to a square and shrunk to 512 px WebP in the
// browser → uploaded to avatars/{my id}/… → saved. Tap the picture (or the camera badge) to change it.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { uploadToBucket } from "@/lib/upload";
import { setAvatar } from "@/actions/monitor";
import { Avatar } from "@/components/ui/misc";

const SIDE = 512;

/** centre square, 512 px, WebP (JPEG where WebP can't be written) */
async function squareImage(file: File): Promise<{ blob: Blob; ext: string }> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const s = Math.min(bmp.width, bmp.height);
  const out = Math.min(SIDE, s);
  const c = document.createElement("canvas");
  c.width = out;
  c.height = out;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, out, out);
  bmp.close();
  for (const [type, ext] of [["image/webp", "webp"], ["image/jpeg", "jpg"]] as const) {
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.86));
    if (blob && blob.type === type) return { blob, ext };
  }
  throw new Error("อ่านรูปนี้ไม่ได้ ลองรูปอื่น");
}

export function AvatarPicker({ userId, name, src, size = 56 }: { userId: string; name: string; src: string | null; size?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [, start] = useTransition();
  const shown = preview ?? src;

  async function pick(file: File | undefined) {
    if (!file) return;
    setErr("");
    if (!file.type.startsWith("image/")) return setErr("เลือกไฟล์รูปภาพ");
    if (file.size > 15 * 1024 * 1024) return setErr("รูปใหญ่เกิน 15 MB");
    setBusy(true);
    try {
      const { blob, ext } = await squareImage(file);
      setPreview(URL.createObjectURL(blob));
      const path = await uploadToBucket("avatars", userId, blob, ext);
      const fd = new FormData();
      fd.set("path", path);
      const r = await setAvatar(fd);
      if (!r.ok) throw new Error(r.error);
      start(() => router.refresh());
    } catch (e) {
      setPreview(null);
      setErr(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setErr("");
    setBusy(true);
    const r = await setAvatar(new FormData());
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setPreview(null);
    start(() => router.refresh());
  }

  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button type="button" onClick={() => input.current?.click()} disabled={busy} aria-label={shown ? "เปลี่ยนรูปโปรไฟล์" : "เพิ่มรูปโปรไฟล์"}
        className="relative rounded-full disabled:opacity-60">
        <Avatar name={name} size={size} src={shown} />
        <span aria-hidden className="absolute -right-0.5 -bottom-0.5 grid size-6 place-items-center rounded-full border-2 border-surface bg-brand text-on-brand">
          <Camera size={13} strokeWidth={2.4} />
        </span>
      </button>
      <input ref={input} type="file" aria-hidden accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => pick(e.target.files?.[0])} />
      {busy && <span className="text-[11px] text-muted" role="status">กำลังบันทึก…</span>}
      {!busy && shown && <button type="button" onClick={remove} className="text-[11px] text-muted underline">ลบรูป</button>}
      {err && <span role="alert" className="max-w-32 text-center text-[11px] text-red">{err}</span>}
    </div>
  );
}
