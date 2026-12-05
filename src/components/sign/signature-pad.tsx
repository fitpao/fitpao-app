"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { SIG_H, SIG_W, toStrokes } from "@/lib/signature";

/**
 * Sign with a finger (or mouse): the drawing goes into a hidden field "strokes" as path commands (lib/signature.ts).
 * Pointer events, so it works the same on phones, tablets and computers; the page doesn't scroll while drawing.
 */
export function SignaturePad({ name = "strokes", label = "ลงชื่อในกรอบ", required = false }: { name?: string; label?: string; required?: boolean }) {
  const box = useRef<HTMLCanvasElement>(null);
  const lines = useRef<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);
  const [value, setValue] = useState("");

  useEffect(() => {
    const c = box.current!;
    const fit = () => {
      const r = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      c.width = r.width * dpr; c.height = r.height * dpr;
      const g = c.getContext("2d")!;
      g.scale(dpr, dpr);
      redraw();
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  function redraw() {
    const c = box.current!, g = c.getContext("2d")!;
    const r = c.getBoundingClientRect();
    g.clearRect(0, 0, r.width, r.height);
    g.lineWidth = 2.4; g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = getComputedStyle(c).color;
    for (const l of lines.current) {
      g.beginPath();
      l.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (l.length === 1) g.lineTo(l[0].x + 0.1, l[0].y);
      g.stroke();
    }
  }
  const at = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const save = () => { const r = box.current!.getBoundingClientRect(); setValue(toStrokes(lines.current, r.width, r.height)); };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}{required ? "" : " (ไม่บังคับ)"}</span>
      <div className="relative">
        <canvas
          ref={box}
          aria-label="กรอบลงชื่อ ใช้นิ้วหรือเมาส์วาดลายเซ็น"
          className="block w-full touch-none rounded-[12px] border-2 border-dashed border-line bg-surface text-ink"
          style={{ aspectRatio: `${SIG_W} / ${SIG_H}` }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; lines.current.push([at(e)]); redraw(); }}
          onPointerMove={(e) => { if (!drawing.current) return; lines.current.at(-1)!.push(at(e)); redraw(); }}
          onPointerUp={() => { drawing.current = false; save(); }}
          onPointerCancel={() => { drawing.current = false; save(); }}
        />
        {!value && <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-muted">เซ็นตรงนี้</span>}
        <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-line" />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">ใช้นิ้ววาดลายเซ็นให้เหมือนเซ็นบนกระดาษ</p>
        <button type="button" onClick={() => { lines.current = []; setValue(""); redraw(); }} className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink"><Eraser size={14} aria-hidden /> ล้าง</button>
      </div>
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
