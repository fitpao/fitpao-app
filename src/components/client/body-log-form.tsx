"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, X } from "lucide-react";
import { saveBodyLog } from "@/actions/body";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Textarea } from "@/components/ui/field";

const FIELDS = [
  ["body_fat_pct", "ไขมัน (%)"], ["muscle_kg", "มวลกล้ามเนื้อ (kg)"], ["waist_cm", "รอบเอว (cm)"], ["hip_cm", "รอบสะโพก (cm)"],
  ["chest_cm", "รอบอก (cm)"], ["arm_cm", "รอบแขน (cm)"], ["thigh_cm", "รอบต้นขา (cm)"],
] as const;
type Key = "weight_kg" | (typeof FIELDS)[number][0];

/** Body metrics with an optional InBody/BIA printout photo (goes to body-photos/{userId}/) */
export function BodyLogForm({ userId, today }: { userId: string; today: string }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(today);
  const [vals, setVals] = useState<Partial<Record<Key, string>>>({});
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function num(k: Key): number | null | undefined {
    const v = (vals[k] ?? "").trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const keys: Key[] = ["weight_kg", ...FIELDS.map((f) => f[0])];
    if (keys.some((k) => num(k) === undefined)) return setError("ตัวเลขไม่ถูกต้อง ตรวจอีกครั้ง");
    if (num("weight_kg") == null) return setError("กรอกน้ำหนัก");
    start(async () => {
      try {
        let photo_path: string | null = null;
        if (file) {
          const { blob, ext } = await compressImage(file);
          photo_path = await uploadToBucket("body-photos", userId, blob, ext);
        }
        const res = await saveBodyLog({
          log_date: date, weight_kg: num("weight_kg")!, body_fat_pct: num("body_fat_pct")!, muscle_kg: num("muscle_kg")!,
          waist_cm: num("waist_cm")!, hip_cm: num("hip_cm")!, chest_cm: num("chest_cm")!, arm_cm: num("arm_cm")!, thigh_cm: num("thigh_cm")!,
          note: note.trim() || null, photo_path,
        });
        if (!res.ok) throw new Error(res.error);
        setVals({});
        setNote("");
        setFile(null);
        setError(null);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      }
    });
  }

  const field = (k: Key, label: string, required = false) => (
    <Label key={k}>
      {label}
      <Input inputMode="decimal" value={vals[k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} required={required} className="num" />
    </Label>
  );

  return (
    <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <Label>
        วันที่วัด
        <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
      </Label>
      {field("weight_kg", "น้ำหนัก (kg)", true)}
      {FIELDS.map(([k, label]) => field(k, label))}
      <Label className="sm:col-span-2 lg:col-span-3">
        หมายเหตุ
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="min-h-10" />
      </Label>
      <div className="flex flex-col justify-end gap-1.5">
        <input
          ref={fileInput} type="file" aria-hidden accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" tabIndex={-1}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <span className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button type="button" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ""; }} aria-label="เอารูปออก"><X size={16} /></button>
          </span>
        ) : (
          <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}><Camera size={16} /> แนบรูปใบผล InBody</Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
        <Button type="submit" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึก"}</Button>
        <FormError message={error} />
      </div>
    </form>
  );
}
