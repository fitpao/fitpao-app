"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Send, X } from "lucide-react";
import { sendReport } from "@/actions/reports";
import { GOAL_MAX, GOALS_MAX, NOTE_MAX } from "@/lib/report";
import { ReportView, type ReportLike } from "@/components/retention/report-view";
import { Button } from "@/components/ui/button";
import { FormError, Input, Textarea } from "@/components/ui/field";

export function ReportComposer({
  clientId, base, draft, renewLabel, coachName,
}: {
  clientId: string;
  /** stats and period computed on the server; the browser never sends numbers */
  base: Omit<ReportLike, "note" | "next_goals">;
  draft: { note: string; next: string[] };
  /** shown when the client's package is ending: e.g. "เหลือ 9 วัน" */
  renewLabel: string | null;
  coachName: string;
}) {
  const router = useRouter();
  const [note, setNote] = useState(draft.note);
  const [goals, setGoals] = useState<string[]>(draft.next.length ? draft.next : [""]);
  const [renew, setRenew] = useState(!!renewLabel);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const sent = useRef(false);

  function send() {
    if (sent.current) return; // double tap
    const next_goals = goals.map((g) => g.trim()).filter(Boolean);
    sent.current = true;
    start(async () => {
      const res = await sendReport({ client_id: clientId, note, next_goals, renew_invite: renew && !!renewLabel });
      if (!res.ok) {
        sent.current = false;
        return setError(res.error);
      }
      router.refresh();
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
      <section className="flex flex-col gap-4 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 lg:sticky lg:top-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          ข้อความจากโค้ช
          <Textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))} maxLength={NOTE_MAX} className="min-h-40 font-normal" />
          <span className="num self-end text-xs font-normal text-muted">{note.length}/{NOTE_MAX}</span>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">เป้าหมายเดือนหน้า</legend>
          {goals.map((g, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="num w-5 shrink-0 text-center text-sm text-muted">{i + 1}</span>
              <Input value={g} maxLength={GOAL_MAX} aria-label={`เป้าหมายข้อ ${i + 1}`} onChange={(e) => setGoals((xs) => xs.map((x, k) => (k === i ? e.target.value : x)))} />
              <button type="button" onClick={() => setGoals((xs) => (xs.length > 1 ? xs.filter((_, k) => k !== i) : [""]))} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label={`ลบเป้าหมายข้อ ${i + 1}`}>
                <X size={16} />
              </button>
            </div>
          ))}
          {goals.length < GOALS_MAX && (
            <button type="button" onClick={() => setGoals((xs) => [...xs, ""])} className="inline-flex items-center gap-1.5 self-start rounded-full px-2 py-1 text-sm font-medium text-brand-ink hover:bg-brand-soft">
              <Plus size={14} /> เพิ่มเป้าหมาย
            </button>
          )}
        </fieldset>
        {renewLabel && (
          <label className="flex items-start gap-2.5 rounded-md bg-surface-2 px-3 py-2.5 text-sm">
            <input type="checkbox" checked={renew} onChange={(e) => setRenew(e.target.checked)} className="mt-0.5 size-4" />
            <span>แนบปุ่มต่ออายุแพ็กเกจ <span className="text-muted">({renewLabel})</span></span>
          </label>
        )}
        <FormError message={error} />
        <Button onClick={send} disabled={busy} size="lg"><Send size={16} /> {busy ? "กำลังส่ง…" : "ส่งสรุปให้ลูกค้า"}</Button>
        <p className="text-xs text-muted">ลูกค้าจะได้ข้อความในแชทพร้อมลิงก์เปิดสรุป ตัวเลขถูกบันทึกไว้ตามวันที่ส่ง</p>
      </section>
      <section aria-label="ตัวอย่างที่ลูกค้าจะเห็น" className="flex min-w-0 flex-col gap-2">
        <p className="text-sm font-medium text-muted">ตัวอย่างที่ลูกค้าจะเห็น</p>
        <ReportView r={{ ...base, note: note.trim(), next_goals: goals.map((g) => g.trim()).filter(Boolean) }} coachName={coachName} />
      </section>
    </div>
  );
}
