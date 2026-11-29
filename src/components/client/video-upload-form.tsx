"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, Video } from "lucide-react";
import { createFormCheck } from "@/actions/form-checks";
import { EXERCISE_LIBRARY } from "@/lib/constants";
import { uploadWithProgress } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Textarea } from "@/components/ui/field";

const MAX_MB = 50; // ต้องตรงกับ file_size_limit ของ bucket form-videos

/** names: the shared exercise library to suggest (the client may still type any name; it isn't added to the library) */
export function VideoUploadForm({ userId, names }: { userId: string; names?: string[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [exercise, setExercise] = useState("");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  function pick(f?: File) {
    setError(null);
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`ไฟล์ใหญ่ ${(f.size / 1024 / 1024).toFixed(0)} MB เกิน ${MAX_MB} MB — ตัดคลิปให้เหลือเฉพาะเซ็ตที่ต้องการ หรือถ่ายที่ 720p`);
      return;
    }
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("เลือกคลิปก่อน");
    setError(null);
    setProgress(0);
    try {
      const path = await uploadWithProgress("form-videos", userId, file, setProgress);
      const res = await createFormCheck({ exercise_name: exercise, video_path: path, note });
      if (!res.ok) throw new Error(res.error);
      router.push(`/client/form-check/${res.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปโหลดไม่สำเร็จ");
      setProgress(null);
    }
  }

  const uploading = progress !== null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <datalist id="fc-exercises">
        {(names ?? EXERCISE_LIBRARY).map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <Label>
        ท่าที่ต้องการให้ตรวจ
        <Input list="fc-exercises" value={exercise} onChange={(e) => setExercise(e.target.value)} placeholder="เช่น Back Squat" required />
      </Label>

      <input ref={input} type="file" aria-hidden accept="video/mp4,video/quicktime,video/webm" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} tabIndex={-1} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={uploading}
        data-tour="form"
        className="flex items-center gap-3 rounded-[16px] border border-dashed border-line bg-surface-2 px-4 py-5 text-left hover:border-brand"
      >
        <Video className="shrink-0 text-muted" size={24} aria-hidden />
        <span className="min-w-0">
          {file ? (
            <>
              <span className="block truncate font-medium">{file.name}</span>
              <span className="num text-sm text-muted">{(file.size / 1024 / 1024).toFixed(1)} MB แตะเพื่อเปลี่ยน</span>
            </>
          ) : (
            <>
              <span className="block font-medium">เลือกคลิปหรือถ่ายใหม่</span>
              <span className="text-sm text-muted">ถ่ายด้านข้างให้เห็นทั้งตัว ไม่เกิน {MAX_MB} MB</span>
            </>
          )}
        </span>
      </button>

      <Label>
        อยากให้โค้ชดูจุดไหนเป็นพิเศษ
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น เซ็ตที่ 3 รู้สึกหลังล่างรับแรง" />
      </Label>

      {uploading && (
        <div aria-live="polite">
          <div className="flex justify-between text-sm">
            <span>กำลังอัปโหลด</span>
            <span className="num">{progress}%</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full bg-brand transition-[width]" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={uploading || !file || !exercise.trim()}>
        <Upload size={18} /> {uploading ? "กำลังส่ง…" : "ส่งให้โค้ชตรวจ"}
      </Button>
    </form>
  );
}
