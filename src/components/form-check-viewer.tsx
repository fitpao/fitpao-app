"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, Send } from "lucide-react";
import { addFormComment, submitReview } from "@/actions/form-checks";
import { formatDateTime } from "@/lib/dates";
import { formatSeconds } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { FormError, Textarea } from "@/components/ui/field";
import type { FormCheck, FormCheckComment } from "@/types/db";

type CommentRow = FormCheckComment & { author_name: string; is_trainer: boolean };

/** วิดีโอ + คอมเมนต์ผูกเวลาในคลิป (แตะเวลาเพื่อกระโดดไปจุดนั้น) + แผงให้คะแนนสำหรับเทรนเนอร์ */
export function FormCheckViewer({
  formCheck,
  videoUrl,
  comments,
  canReview,
}: {
  formCheck: FormCheck;
  videoUrl: string | null;
  comments: CommentRow[];
  canReview: boolean;
}) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [body, setBody] = useState("");
  const [pinTime, setPinTime] = useState(canReview);
  const [currentTime, setCurrentTime] = useState(0);
  const [score, setScore] = useState<number | null>(formCheck.score);
  const [summary, setSummary] = useState(formCheck.summary ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const sorted = [...comments].sort(
    (a, b) => (a.video_time_seconds ?? Infinity) - (b.video_time_seconds ?? Infinity) || a.created_at.localeCompare(b.created_at),
  );

  function seek(t: number) {
    if (!video.current) return;
    video.current.currentTime = t;
    video.current.pause();
    video.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function postComment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const t = pinTime ? (video.current?.currentTime ?? 0) : null;
    startTransition(async () => {
      const res = await addFormComment(formCheck.id, body, t);
      if (!res.ok) return setError(res.error);
      setBody("");
      router.refresh();
    });
  }

  function review() {
    if (!score) return setError("เลือกคะแนนก่อน");
    setError(null);
    startTransition(async () => {
      const res = await submitReview(formCheck.id, score, summary);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-3 lg:sticky lg:top-6">
        {videoUrl ? (
          <video
            ref={video}
            src={videoUrl}
            controls
            playsInline
            preload="metadata"
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            className="aspect-[9/16] max-h-[70vh] w-full rounded-[16px] bg-black object-contain sm:aspect-video"
          />
        ) : (
          <div className="flex aspect-video items-center justify-center rounded-[16px] bg-surface-2 text-sm text-muted">
            เปิดวิดีโอไม่ได้ ลองรีเฟรชหน้า
          </div>
        )}
        {formCheck.client_note && (
          <p className="rounded-md bg-surface px-3 py-2 text-[15px]">
            <span className="text-muted">ลูกค้าถาม: </span>
            {formCheck.client_note}
          </p>
        )}
        <p className="flex gap-2 text-xs text-muted">
          <span className="hidden sm:inline">ปุ่มลัด</span>
          <button type="button" className="underline" onClick={() => video.current && (video.current.playbackRate = 0.25)}>
            ช้า 0.25×
          </button>
          <button type="button" className="underline" onClick={() => video.current && (video.current.playbackRate = 0.5)}>
            0.5×
          </button>
          <button type="button" className="underline" onClick={() => video.current && (video.current.playbackRate = 1)}>
            ปกติ
          </button>
        </p>
      </div>

      <div className="flex flex-col gap-4">
        {/* ผลตรวจ */}
        {canReview ? (
          <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4" data-tour="score">
            <h2 className="font-semibold">ให้คะแนนฟอร์ม</h2>
            <div className="mt-3 grid grid-cols-10 gap-1" role="radiogroup" aria-label="คะแนน 1 ถึง 10">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={score === n}
                  onClick={() => setScore(n)}
                  className={`num h-10 rounded-md text-sm font-semibold ${
                    score === n
                      ? n >= 8
                        ? "bg-green text-on-accent"
                        : n >= 5
                          ? "bg-yellow text-ink"
                          : "bg-red text-on-accent"
                      : "border border-line text-muted hover:bg-surface-2"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <Textarea
              className="mt-3"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="สรุปสิ่งที่ทำได้ดี และ 1–2 จุดที่ต้องแก้ก่อน"
              aria-label="สรุปผลตรวจ"
            />
            <Button className="mt-3 w-full" onClick={review} disabled={pending || !score}>
              {formCheck.status === "reviewed" ? "อัปเดตผลตรวจ" : "ส่งผลตรวจให้ลูกค้า"}
            </Button>
          </section>
        ) : formCheck.status === "reviewed" ? (
          <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
            <p className="text-sm text-muted">คะแนนจากโค้ช</p>
            <p className="num text-4xl font-semibold">
              {formCheck.score}
              <span className="text-lg text-muted">/10</span>
            </p>
            <div className="mt-2 flex gap-0.5" aria-hidden>
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${i < (formCheck.score ?? 0) ? "bg-green" : "bg-surface-2"}`} />
              ))}
            </div>
            {formCheck.summary && <p className="mt-3 text-[15px]">{formCheck.summary}</p>}
          </section>
        ) : (
          <p className="rounded-[16px] bg-yellow-soft px-4 py-3 text-[15px]">โค้ชยังไม่ได้ตรวจ จะมีแจ้งในหน้านี้และหน้าแรก</p>
        )}

        {/* คอมเมนต์ */}
        <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)]">
          <h2 className="border-b border-line px-4 py-3 font-semibold">คอมเมนต์</h2>
          {sorted.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">{canReview ? "เล่นคลิป หยุดตรงจุดที่ต้องแก้ แล้วพิมพ์คอมเมนต์" : "ยังไม่มีคอมเมนต์"}</p>
          ) : (
            <ul className="divide-y divide-line">
              {sorted.map((c) => (
                <li key={c.id} className="flex gap-3 px-4 py-3">
                  {c.video_time_seconds != null ? (
                    <button
                      type="button"
                      onClick={() => seek(c.video_time_seconds!)}
                      className="num h-7 shrink-0 rounded bg-brand-soft px-2 text-sm font-semibold text-brand-ink hover:bg-brand-fill hover:text-on-brand"
                      aria-label={`ไปที่วินาที ${formatSeconds(c.video_time_seconds)}`}
                    >
                      {formatSeconds(c.video_time_seconds)}
                    </button>
                  ) : (
                    <span className="w-12 shrink-0" />
                  )}
                  <div className="min-w-0 text-[15px]">
                    <p>{c.body}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {c.is_trainer ? "โค้ช" : c.author_name} {formatDateTime(c.created_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={postComment} className="flex flex-col gap-2 border-t border-line p-3">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="พิมพ์คอมเมนต์" aria-label="คอมเมนต์" className="min-h-16" />
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={pinTime} onChange={(e) => setPinTime(e.target.checked)} className="size-4 accent-[var(--brand)]" />
                <Clock size={14} aria-hidden /> ผูกกับวินาที <span className="num text-ink">{formatSeconds(currentTime)}</span>
              </label>
              <Button type="submit" size="sm" disabled={pending || !body.trim()}>
                <Send size={14} /> ส่ง
              </Button>
            </div>
          </form>
        </section>
        <FormError message={error} />
      </div>
    </div>
  );
}
