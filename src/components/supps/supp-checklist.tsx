"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { setSupplementTaken } from "@/actions/supplements";
import { TIMING, type SuppTiming } from "@/lib/supps";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field";

export interface ChecklistItem { id: string; name: string; dose: string; timing: SuppTiming; note: string | null; taken: boolean }

/** Today's supplements; each tick saves at once */
export function SuppChecklist({ items, date }: { items: ChecklistItem[]; date: string }) {
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const [state, apply] = useOptimistic(items, (cur, change: { ids: string[]; taken: boolean }) =>
    cur.map((i) => (change.ids.includes(i.id) ? { ...i, taken: change.taken } : i)),
  );
  const done = state.filter((i) => i.taken).length;

  function set(ids: string[], taken: boolean) {
    setError(null);
    start(async () => {
      apply({ ids, taken });
      const results = await Promise.all(ids.map((id) => setSupplementTaken(id, date, taken)));
      const bad = results.find((r) => !r.ok);
      if (bad && !bad.ok) setError(bad.error);
    });
  }

  if (!items.length) return <p className="p-4 text-[15px] text-muted">วันนี้ไม่มีอาหารเสริมที่ต้องทาน</p>;
  return (
    <div>
      <ul className="divide-y divide-line">
        {state.map((i) => (
          <li key={i.id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={i.taken}
              onClick={() => set([i.id], !i.taken)}
              className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2"
            >
              <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border-2 ${i.taken ? "border-green bg-green text-on-accent" : "border-line bg-surface"}`}>
                {i.taken && <Check size={16} strokeWidth={3} aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${i.taken ? "text-muted line-through decoration-1" : ""}`}>{i.name}</span>
                <span className="block text-sm text-muted">{i.dose}{i.note ? ` · ${i.note}` : ""}</span>
              </span>
              <span className="shrink-0 text-sm text-muted">{TIMING[i.timing]}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
        <p className="text-sm text-muted">
          ทานแล้ว <span className="num font-semibold text-ink">{done}</span>/{state.length}
        </p>
        {done < state.length && (
          <Button size="sm" variant="secondary" onClick={() => set(state.filter((i) => !i.taken).map((i) => i.id), true)}>
            <Check size={16} aria-hidden /> ทานครบทุกรายการ
          </Button>
        )}
      </div>
      <div className="px-4 pb-3 empty:hidden">
        <FormError message={error} />
      </div>
    </div>
  );
}
