"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, X } from "lucide-react";
import { createMealLog } from "@/actions/meals";
import { compressImage, uploadToBucket } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { FormError, Input } from "@/components/ui/field";

export function MealPhotoUpload({
  userId,
  mealId,
  date,
  label = "ส่งรูปที่กินจริง",
  tourTarget = false,
}: {
  userId: string;
  mealId: string | null;
  date: string;
  label?: string;
  /** the getting-started guide points at this one */
  tourTarget?: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function reset() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setNote("");
    if (input.current) input.current.value = "";
  }

  function send() {
    if (!file) return;
    startTransition(async () => {
      try {
        const { blob, ext } = await compressImage(file);
        const path = await uploadToBucket("meal-photos", userId, blob, ext);
        const res = await createMealLog({ meal_id: mealId, log_date: date, photo_path: path, note });
        if (!res.ok) throw new Error(res.error);
        reset();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
      }
    });
  }

  return (
    <div>
      <input
        ref={input}
        type="file" aria-hidden
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => pick(e.target.files?.[0])}
        tabIndex={-1}
      />
      {!file ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()} data-tour={tourTarget ? "meal" : undefined}>
          <Camera size={16} /> {label}
        </Button>
      ) : (
        <div className="flex items-start gap-3 rounded-md border border-line bg-surface-2 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- object URL ใช้ next/image ไม่ได้ */}
          <img src={preview!} alt="รูปที่เลือก" className="size-20 shrink-0 rounded object-cover" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="หมายเหตุ เช่น เปลี่ยนเป็นข้าวกล้อง" />
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={send} disabled={busy}>
                {busy ? "กำลังส่ง…" : "ส่งให้โค้ช"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={reset} disabled={busy} aria-label="ยกเลิก">
                <X size={16} />
              </Button>
            </div>
            <FormError message={error} />
          </div>
        </div>
      )}
    </div>
  );
}
