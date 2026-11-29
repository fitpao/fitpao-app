"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ImagePlus, Loader2, Sparkles, Wand2, X } from "lucide-react";
import { AI_BACKGROUND, AI_MODELS, AI_QUALITY, AI_SIZES, AI_STYLES, N_MAX, PROMPT_MAX, REF_BYTES_MAX, REF_TYPES, REFS_MAX, type AiBackground, type AiQuality, type AiSize, type AiStyle } from "@/lib/ai-images";
import { uploadToBucket } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";

interface Ref { key: string; path: string; preview: string; name: string }
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-navy bg-navy text-white" : "border-line bg-surface hover:border-navy/50"}`;

/**
 * The back office's picture maker (README 6.48): words → pictures, or reference pictures + words → an edited picture.
 * Reference pictures go from this browser straight to the private bucket (ai-drafts/refs/{admin}/…); the request
 * goes to /api/admin/ai-images, which calls OpenAI with the server's key. New pictures land in the library as drafts.
 */
export function AiGenerator({ adminId, model, used, limit, startRef }: { adminId: string; model: string; used: number; limit: number; startRef?: { path: string; preview: string; title: string } | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"generate" | "edit">(startRef ? "edit" : "generate");
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [style, setStyle] = useState<AiStyle>(startRef ? "none" : "icon3d");
  const [size, setSize] = useState<AiSize>("1024x1024");
  const [quality, setQuality] = useState<AiQuality>("medium");
  const [background, setBackground] = useState<AiBackground>("auto");
  const [n, setN] = useState(1);
  const [pick, setPick] = useState(model);
  const [refs, setRefs] = useState<Ref[]>(startRef ? [{ key: startRef.path, path: startRef.path, preview: startRef.preview, name: startRef.title }] : []);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  const [made, setMade] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  // the object URLs of local previews are let go when the form goes away
  useEffect(() => () => refs.forEach((r) => r.preview.startsWith("blob:") && URL.revokeObjectURL(r.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const left = Math.max(0, limit - used);
  const transparentSlow = background === "transparent";

  async function addFiles(list: FileList | null) {
    setErr("");
    const files = Array.from(list ?? []).slice(0, REFS_MAX - refs.length);
    if (!files.length) return;
    setUploading(true);
    try {
      for (const f of files) {
        if (!REF_TYPES.includes(f.type as (typeof REF_TYPES)[number])) throw new Error("ใช้ภาพ PNG, JPG หรือ WebP");
        if (f.size > REF_BYTES_MAX) throw new Error("ภาพอ้างอิงใหญ่เกิน 10 MB");
        const path = await uploadToBucket("ai-drafts", `refs/${adminId}`, f, f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg");
        setRefs((r) => [...r, { key: path, path, preview: URL.createObjectURL(f), name: f.name }]);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMade([]);
    if (prompt.trim().length < 3) return setErr("พิมพ์คำอธิบายภาพอย่างน้อย 3 ตัวอักษร");
    if (mode === "edit" && !refs.length) return setErr("เพิ่มภาพอ้างอิงอย่างน้อย 1 ภาพ");
    setBusy(true);
    setSecs(0);
    try {
      const r = await fetch("/api/admin/ai-images", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, prompt, title: title || undefined, style, size, quality, background, n, model: pick, refs: mode === "edit" ? refs.map((x) => x.path) : [] }),
      });
      const j = (await r.json().catch(() => ({}))) as { ids?: string[]; error?: string };
      if (!r.ok || !j.ids) throw new Error(j.error ?? `สร้างภาพไม่สำเร็จ (${r.status})`);
      setMade(j.ids);
      router.refresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "สร้างภาพไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 md:p-5" aria-busy={busy}>
      {/* what to make */}
      <div role="radiogroup" aria-label="แบบการสร้าง" className="grid grid-cols-2 gap-1 rounded-[14px] bg-surface-2 p-1">
        {([["generate", "สร้างจากข้อความ", Sparkles], ["edit", "แก้จากภาพอ้างอิง", Wand2]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={`flex items-center justify-center gap-2 rounded-[9px] px-3 py-2.5 text-sm ${mode === k ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}>
            <Icon size={17} aria-hidden />{label}
          </button>
        ))}
      </div>

      {mode === "edit" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">ภาพอ้างอิง <span className="font-normal text-muted">(สูงสุด {REFS_MAX} ภาพ · PNG/JPG/WebP ไม่เกิน 10 MB)</span></legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {refs.map((r) => (
              <div key={r.key} className="relative aspect-square overflow-hidden rounded-[16px] border border-line bg-surface-2">
                <img src={r.preview} alt={r.name} className="size-full object-cover" />
                <button type="button" onClick={() => setRefs((x) => x.filter((y) => y.key !== r.key))} aria-label={`เอา ${r.name} ออก`} className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-black/60 text-white"><X size={15} aria-hidden /></button>
              </div>
            ))}
            {refs.length < REFS_MAX && (
              <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-[16px] border-2 border-dashed border-line text-center text-xs text-muted hover:border-navy/50 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
                {uploading ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <ImagePlus size={22} aria-hidden />}
                {uploading ? "กำลังอัปโหลด…" : "เพิ่มภาพ"}
                <input ref={fileRef} type="file" accept={REF_TYPES.join(",")} multiple className="sr-only" onChange={(e) => addFiles(e.target.files)} />
              </label>
            )}
          </div>
          <p className="text-xs text-muted">หรือเลือกภาพจาก <Link href="/admin/ai-images?tab=library" className="text-brand-ink underline">คลังภาพ</Link> แล้วกด “แก้ภาพนี้” · ใช้ภาพคนจริงเฉพาะที่ได้รับอนุญาตแล้ว</p>
        </fieldset>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-prompt" hint={`${prompt.length.toLocaleString("th-TH")}/${PROMPT_MAX.toLocaleString("th-TH")}`}>{mode === "edit" ? "อยากให้แก้อะไร" : "อธิบายภาพที่ต้องการ"}</Label>
        <Textarea id="ai-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, PROMPT_MAX))} rows={4} required
          placeholder={mode === "edit" ? "เช่น เปลี่ยนพื้นหลังเป็นยิมสว่าง ๆ ให้เสื้อเป็นสีส้มฟิตเป้า คงหน้าคนไว้เหมือนเดิม" : "เช่น ไอคอนดัมเบลคู่ สไตล์ 3D นุ่ม ๆ สีกรมกับส้ม พื้นโปร่งใส"} />
        <p className="text-xs text-muted">เขียนไทยหรืออังกฤษก็ได้ บอกสิ่งที่อยู่ในภาพ มุมมอง แสง สี และสิ่งที่ไม่ต้องการ (เช่น ไม่มีตัวหนังสือ)</p>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">สไตล์</legend>
        <div className="flex flex-wrap gap-2">
          {AI_STYLES.map((s) => <button key={s.id} type="button" aria-pressed={style === s.id} onClick={() => setStyle(s.id)} className={chip(style === s.id)}>{s.label}</button>)}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5"><Label htmlFor="ai-size">ขนาด</Label>
          <Select id="ai-size" value={size} onChange={(e) => setSize(e.target.value as AiSize)}>{AI_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}{s.w ? ` · ${s.w}×${s.h}` : ""}</option>)}</Select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ai-quality">คุณภาพ</Label>
          <Select id="ai-quality" value={quality} onChange={(e) => setQuality(e.target.value as AiQuality)}>{AI_QUALITY.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ai-bg">พื้นหลัง</Label>
          <Select id="ai-bg" value={background} onChange={(e) => setBackground(e.target.value as AiBackground)}>{AI_BACKGROUND.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ai-n">จำนวน</Label>
          <Select id="ai-n" value={n} onChange={(e) => setN(Number(e.target.value))}>{Array.from({ length: N_MAX }, (_, i) => i + 1).map((x) => <option key={x} value={x} disabled={x > left}>{x} ภาพ</option>)}</Select></div>
      </div>

      <details className="rounded-[16px] bg-surface-2 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">ตั้งค่าเพิ่ม</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5"><Label htmlFor="ai-model">โมเดล</Label>
            <Select id="ai-model" value={pick} onChange={(e) => setPick(e.target.value)}>{AI_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ai-title">ชื่อภาพในคลัง (ไม่บังคับ)</Label>
            <Input id="ai-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ไอคอนเทรนออนไลน์ v2" /></div>
        </div>
      </details>

      {transparentSlow && <p className="text-xs text-muted">พื้นโปร่งใสบางโมเดลยังเป็นรุ่นทดลอง ถ้าไม่สำเร็จให้ลอง “มีพื้นหลัง”</p>}
      {err && <p role="alert" className="rounded-[16px] bg-red-soft px-3 py-2 text-sm text-red">{err}</p>}
      {made.length > 0 && (
        <p role="status" className="rounded-[16px] bg-green-soft px-3 py-2 text-sm text-green">
          ได้ภาพใหม่ {made.length} ภาพ รออนุมัติอยู่ในคลัง · <Link href={`/admin/ai-images/${made[0]}`} className="font-semibold underline">ดูและอนุมัติ</Link>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted">ใช้ไปแล้ววันนี้ {used}/{limit} ภาพ · ภาพใหม่ยังไม่ขึ้นในแอปจนกว่าจะอนุมัติ</span>
        <Button type="submit" disabled={busy || uploading || left < n} className="min-w-44">
          {busy ? <><Loader2 size={17} className="animate-spin" aria-hidden />กำลังสร้าง… {secs} วิ</> : mode === "edit" ? <><Wand2 size={17} aria-hidden />แก้ภาพ</> : <><Sparkles size={17} aria-hidden />สร้างภาพ</>}
        </Button>
      </div>
      {busy && <p className="text-xs text-muted" aria-live="polite">คุณภาพสูงอาจใช้เวลา 1–2 นาที อย่าเพิ่งปิดหรือออกจากหน้านี้จนกว่าจะเสร็จ</p>}
    </form>
  );
}
