"use client";

import { useRef, useState } from "react";
import { FileText, ImagePlus, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { checkDoc, MAX_CERTS, type DocAllow } from "@/lib/coach";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

/**
 * Documents for the trainer application and profile changes. A file goes straight from the browser to the private
 * kyc-docs bucket in the trainer's own folder as soon as it is picked (pictures shrunk first, PDF up to 5 MB);
 * the form then sends only its path. A file replaced before sending is deleted again.
 */
export interface DocValue { path: string; url?: string | null; name?: string; size?: number; type?: string }

const kb = (n?: number) => (n == null ? "" : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isPdf = (v: DocValue) => v.type === "application/pdf" || /\.pdf$/i.test(v.path);

async function upload(userId: string, file: File, allow: DocAllow, maxSide: number): Promise<DocValue | string> {
  const bad = checkDoc(file, allow);
  if (bad) return bad;
  try {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const path = await uploadToBucket("kyc-docs", userId, file, "pdf");
      return { path, name: file.name, size: file.size, type: "application/pdf" };
    }
    const { blob, ext } = await compressImage(file, maxSide);
    if (blob.size > 5 * 1024 * 1024) return "รูปใหญ่เกินไป ลองถ่ายใหม่หรือใช้รูปที่เล็กลง";
    if (!["jpg", "jpeg", "png", "webp"].includes(ext)) return "เบราว์เซอร์นี้อ่านรูปนี้ไม่ได้ ลองบันทึกเป็น JPG หรือ PNG ก่อน";
    const path = await uploadToBucket("kyc-docs", userId, blob, ext === "jpeg" ? "jpg" : ext);
    return { path, url: URL.createObjectURL(blob), name: file.name.replace(/\.\w+$/, "") + `.${ext}`, size: blob.size, type: blob.type || "image/jpeg" };
  } catch (e) {
    return e instanceof Error ? `อัปโหลดไม่สำเร็จ: ${e.message}` : "อัปโหลดไม่สำเร็จ ลองใหม่";
  }
}

/** delete an upload that was replaced before the form was sent (saved files are cleaned up by the server) */
const discard = (path: string) => void createClient().storage.from("kyc-docs").remove([path]).catch(() => {});

export function DocThumb({ v, size = 56, round = false }: { v: DocValue; size?: number; round?: boolean }) {
  if (isPdf(v) || !v.url) {
    return <span className="grid shrink-0 place-items-center rounded-lg bg-red-soft text-red" style={{ width: size, height: size }}><FileText size={size / 2.4} aria-hidden /></span>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- a private signed link or a local preview
  return <img src={v.url} alt="" className={`shrink-0 object-cover ${round ? "rounded-full" : "rounded-lg"}`} style={{ width: size, height: size }} />;
}

/** one document: pick (uploads right away), see, replace or remove; the path goes in a hidden field */
export function DocField({ userId, name, label, hint, initial, allow = "imageOrPdf", round = false, maxSide = 1600, onChange }: {
  userId: string; name?: string; label: string; hint?: string; initial?: DocValue | null; allow?: DocAllow; round?: boolean; maxSide?: number;
  onChange?: (v: DocValue | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState<DocValue | null>(initial ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `doc-${name ?? label}`.replace(/\W+/g, "-");
  const set = (v: DocValue | null) => {
    if (value && value.path !== initial?.path && value.path !== v?.path) discard(value.path);
    setValue(v);
    onChange?.(v);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium" id={`${id}-l`}>{label}</span>
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-surface-2/50 p-2.5">
        {value ? <DocThumb v={value} round={round} /> : (
          <span className={`grid size-14 shrink-0 place-items-center bg-surface text-muted ${round ? "rounded-full" : "rounded-lg"}`}>{allow === "image" ? <ImagePlus size={22} aria-hidden /> : <FileText size={22} aria-hidden />}</span>
        )}
        <span className="min-w-0 flex-1 text-sm">
          {value ? (
            <><span className="block truncate font-medium">{value.name ?? (value.path === initial?.path ? "ไฟล์ที่ส่งไว้" : "ไฟล์ใหม่")}</span><span className="text-muted">{value.size ? kb(value.size) : "แนบแล้ว"}</span></>
          ) : <span className="text-muted">{hint ?? (allow === "image" ? "รูปภาพ" : "รูปภาพ หรือ PDF ไม่เกิน 5 MB")}</span>}
        </span>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => ref.current?.click()} aria-describedby={`${id}-l`}>{busy ? "กำลังส่งไฟล์…" : value ? "เปลี่ยน" : "แนบไฟล์"}</Button>
        {value && !busy && <Button type="button" size="sm" variant="ghost" onClick={() => set(null)} aria-label={`เอา${label}ออก`}><X size={16} aria-hidden /></Button>}
      </div>
      {value && hint && <span className="text-xs text-muted">{hint}</span>}
      {err && <p role="alert" className="text-sm text-red">{err}</p>}
      {name && <input type="hidden" name={name} value={value?.path ?? ""} />}
      <input ref={ref} id={id} type="file" className="hidden" aria-labelledby={`${id}-l`}
        accept={allow === "image" ? "image/jpeg,image/png,image/webp,image/heic,image/heif" : "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          const r = await upload(userId, file, allow, maxSide);
          setBusy(false);
          if (typeof r === "string") return setErr(r);
          setErr(null);
          set(r);
        }} />
    </div>
  );
}

export interface CertRow { name: string; path?: string; url?: string | null; verified?: boolean; saved?: boolean }

/** certificates: a name and a file each, add as many as needed (up to 10); the list goes in one hidden field (JSON) */
export function CertRows({ userId, initial, name = "certs", requireFiles = true }: { userId: string; initial: CertRow[]; name?: string; requireFiles?: boolean }) {
  const [rows, setRows] = useState<CertRow[]>(initial.length ? initial : [{ name: "" }]);
  const [keys, setKeys] = useState(() => rows.map((_, i) => i));
  const set = (i: number, patch: Partial<CertRow>) => setRows((r) => r.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const payload = rows.filter((c) => c.name.trim() || c.path).map((c) => (c.path && (!c.saved || requireFiles) ? { name: c.name.trim(), path: c.path } : { name: c.name.trim() }));
  return (
    <div className="flex flex-col gap-3">
      {rows.map((c, i) => (
        <div key={keys[i]} className="flex flex-col gap-2 rounded-xl border border-line p-3">
          <div className="flex items-center gap-2">
            <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold">{i + 1}</span>
            <Input value={c.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="ชื่อใบรับรอง เช่น ISSA CPT" maxLength={120} aria-label={`ชื่อใบรับรองที่ ${i + 1}`} />
            {rows.length > 1 && (
              <Button type="button" size="sm" variant="ghost" aria-label={`เอาใบรับรองที่ ${i + 1} ออก`} onClick={() => {
                if (c.path && !c.saved) discard(c.path);
                setRows((r) => r.filter((_, j) => j !== i));
                setKeys((k) => k.filter((_, j) => j !== i));
              }}><Trash2 size={16} aria-hidden /></Button>
            )}
          </div>
          {c.verified && <p className="inline-flex items-center gap-1 text-xs text-green"><ShieldCheck size={14} aria-hidden /> ตรวจแล้ว · แนบไฟล์ใหม่ถ้าต้องการเปลี่ยน</p>}
          <DocField userId={userId} label={`ไฟล์ใบรับรองที่ ${i + 1}`} initial={c.path ? { path: c.path, url: c.url } : null}
            onChange={(v) => set(i, v ? { path: v.path, url: v.url, saved: false, verified: false } : { path: undefined, url: undefined, saved: false })} />
        </div>
      ))}
      {rows.length < MAX_CERTS && (
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => { setRows((r) => [...r, { name: "" }]); setKeys((k) => [...k, Math.max(-1, ...k) + 1]); }}>
          <Plus size={16} aria-hidden /> เพิ่มใบรับรอง
        </Button>
      )}
      <input type="hidden" name={name} value={JSON.stringify(payload)} />
    </div>
  );
}
