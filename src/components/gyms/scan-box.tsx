"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, XCircle } from "lucide-react";
import { gymScan } from "@/actions/gym";
import type { ScanState } from "@/lib/gym";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

/**
 * The counter: a hardware QR scanner types the code + Enter into the box (it keeps focus), or staff type it,
 * or the phone camera reads it where the browser can (BarcodeDetector: Chrome on Android, not iPhone Safari).
 */
export function ScanBox() {
  const [state, action] = useActionState<ScanState, FormData>(gymScan, null);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState(false);
  const [canCam, setCanCam] = useState(false);

  useEffect(() => setCanCam(typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia), []);
  useEffect(() => {
    if (!state) return;
    if (input.current) input.current.value = "";
    input.current?.focus();
  }, [state]);

  useEffect(() => {
    if (!cam) return;
    let stop = false;
    let stream: MediaStream | null = null;
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const det = new Ctor({ formats: ["qr_code"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0]?.rawValue && input.current) {
            input.current.value = found[0].rawValue;
            form.current?.requestSubmit();
            setCam(false);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setCam(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam]);

  return (
    <div className="flex flex-col gap-3">
      <form ref={form} action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
          สแกนหรือพิมพ์รหัสบัตร หรือรหัสรางวัลภารกิจ
          <input ref={input} name="code" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={200} placeholder="ABCD2345"
            className="num h-12 min-w-0 rounded-[14px] border border-line bg-surface px-3.5 text-xl tracking-[0.2em] text-ink uppercase placeholder:text-muted/60 focus:border-lime focus:ring-4 focus:ring-lime/40 focus:outline-none" />
        </label>
        <SubmitButton variant="key" className="h-12">เช็คอิน</SubmitButton>
        {canCam && <Button type="button" variant="secondary" className="h-12" onClick={() => setCam((v) => !v)}><Camera size={18} aria-hidden /> {cam ? "ปิดกล้อง" : "กล้อง"}</Button>}
      </form>
      {cam && <video ref={video} muted playsInline className="aspect-video w-full max-w-md rounded-lg bg-black object-cover" />}
      {state && (
        <div role="status" aria-live="assertive" className={`flex items-start gap-3 rounded-[16px] p-4 ${state.ok ? "bg-green-soft" : "bg-red-soft"}`}>
          {state.ok ? <CheckCircle2 size={32} className="shrink-0 text-green" aria-hidden /> : <XCircle size={32} className="shrink-0 text-red" aria-hidden />}
          <div className="min-w-0">
            <p className={`text-xl font-semibold ${state.ok ? "text-green" : "text-red"}`}>{state.title}</p>
            {state.name && <p className="text-[15px] font-medium text-ink">{state.name}{state.item ? ` · ${state.item}` : ""}</p>}
            <p className="text-sm text-ink/80">{state.detail}</p>
          </div>
        </div>
      )}
    </div>
  );
}
