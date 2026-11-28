"use client";

// What to get ready before a session (README 6.59): the trainer's list (or the app's) plus what the trainer asked for
// this session (marked "เทรนเนอร์ฝาก"). A tap ticks it at once and saves it, so the trainer sees how many are ready.
import { useState, useTransition } from "react";
import { Check, PartyPopper, Pin } from "lucide-react";
import { tickPrep } from "@/actions/onsite";
import { prepProgress, type PrepItem } from "@/lib/session-prep";

export function PrepList({ sessionId, items, done: initial }: { sessionId: string; items: PrepItem[]; done: string[] }) {
  const [done, setDone] = useState<string[]>(initial);
  const [err, setErr] = useState("");
  const [, start] = useTransition();
  const has = (l: string) => done.some((d) => d.toLowerCase() === l.toLowerCase());
  const toggle = (label: string) => {
    const on = !has(label);
    const before = done;
    setErr("");
    setDone(on ? [...done, label] : done.filter((d) => d.toLowerCase() !== label.toLowerCase()));
    start(async () => {
      const r = await tickPrep(sessionId, label, on);
      if (!r.ok) { setDone(before); setErr(r.error ?? "บันทึกไม่สำเร็จ"); }
    });
  };
  const { ready, total, all } = prepProgress(items, done);
  const asked = items.some((i) => i.fromTrainer);
  return (
    <div className="bg-black/15 px-5 py-4">
      <p className="mb-2.5 flex flex-wrap items-center gap-2 text-sm font-semibold">
        {all ? <><PartyPopper size={18} aria-hidden /> พร้อมลุยแล้ว!</> : <>เตรียมตัว <span className="num font-normal opacity-75">{ready}/{total}</span></>}
        {asked && <span className="text-xs font-normal opacity-75">· เทรนเนอร์เป็นคนกำหนด</span>}
      </p>
      <ul className="flex flex-wrap gap-2" aria-label="ของที่ต้องเตรียม">
        {items.map(({ label, extra }) => {
          const on = has(label);
          return (
            <li key={label}>
              <button type="button" aria-pressed={on} onClick={() => toggle(label)} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-sm transition-colors ${on ? "bg-white font-semibold text-green" : "border border-white/40 text-white"}`}>
                {on ? <Check size={15} strokeWidth={3} aria-hidden /> : <span className="size-[15px] shrink-0 rounded-full border border-white/60" aria-hidden />} {label}
                {extra && !on && <Pin size={13} className="text-[#ffb39f]" aria-label="เทรนเนอร์ฝาก" />}
              </button>
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="mt-2 text-xs text-[#ffd2c6]">{err}</p>}
    </div>
  );
}
