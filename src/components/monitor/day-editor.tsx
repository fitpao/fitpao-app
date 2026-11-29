"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { updateWorkoutDay } from "@/actions/monitor";
import type { ExerciseLib } from "@/lib/exercises";
import { ExerciseDatalist, ExerciseHint, EX_LIST, snapName } from "@/components/trainer/exercise-hint";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label } from "@/components/ui/field";

interface Ex { key: string; name: string; sets: string; reps: string; weight_kg: string; rest_seconds: string; tempo: string; notes: string }
export interface DayInitial {
  title: string; notes: string; is_rest_day: boolean;
  exercises: { name: string; sets: number; reps: string; weight_kg: number | null; rest_seconds: number | null; tempo: string | null; notes: string | null }[];
}
const uid = () => Math.random().toString(36).slice(2, 10);
const blank = (): Ex => ({ key: uid(), name: "", sets: "3", reps: "8-12", weight_kg: "", rest_seconds: "90", tempo: "", notes: "" });
const toNum = (v: string) => (v.trim() === "" ? null : Number(v));

/** Edit one planned day (exercises, sets, reps, weight) before the client logs it */
export function DayEditor({ clientId, workoutId, initial, backHref, library }: { clientId: string; workoutId: string; initial: DayInitial; backHref: string; library: ExerciseLib }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [notes, setNotes] = useState(initial.notes);
  const [rest, setRest] = useState(initial.is_rest_day);
  const [exs, setExs] = useState<Ex[]>(() =>
    initial.exercises.map((e) => ({
      key: uid(), name: e.name, sets: String(e.sets), reps: e.reps, weight_kg: e.weight_kg == null ? "" : String(Number(e.weight_kg)),
      rest_seconds: e.rest_seconds == null ? "" : String(e.rest_seconds), tempo: e.tempo ?? "", notes: e.notes ?? "",
    })),
  );
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const upd = (key: string, p: Partial<Ex>) => setExs((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) => setExs((xs) => { const n = [...xs]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });

  function save() {
    setError(null);
    const exercises = exs.filter((e) => e.name.trim()).map((e) => ({
      name: e.name.trim(), sets: Number(e.sets) || 1, reps: e.reps.trim() || "8", weight_kg: toNum(e.weight_kg), rest_seconds: toNum(e.rest_seconds), tempo: e.tempo.trim(), notes: e.notes.trim(),
    }));
    start(async () => {
      const res = await updateWorkoutDay({ workout_id: workoutId, client_id: clientId, title, notes, is_rest_day: rest, exercises, notify });
      if (!res.ok) return setError(res.error);
      router.push(backHref);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <ExerciseDatalist lib={library} />
      <section className="flex flex-wrap items-end gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
        <Label>ชื่อวัน<Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Push / Lower A / Full body" className="w-60" /></Label>
        <label className="flex h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={rest} onChange={(e) => setRest(e.target.checked)} className="size-4 accent-[var(--brand)]" /> วันพัก
        </label>
        <div className="min-w-60 flex-1"><Label>หมายเหตุของวัน<Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} /></Label></div>
      </section>

      {!rest && (
        <ol className="flex flex-col gap-3">
          {exs.map((ex, i) => (
            <li key={ex.key} className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
              <div className="flex items-center gap-2">
                <span className="num w-5 text-sm text-muted">{i + 1}</span>
                <Input list={EX_LIST} value={ex.name} onChange={(e) => upd(ex.key, { name: e.target.value })} onBlur={() => snapName(library, ex.name) !== ex.name && upd(ex.key, { name: snapName(library, ex.name) })} placeholder="พิมพ์หรือเลือกท่า" aria-label="ชื่อท่า" autoComplete="off" maxLength={60} />
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded-md p-2 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="เลื่อนขึ้น"><ArrowUp size={16} /></button>
                <button type="button" disabled={i === exs.length - 1} onClick={() => move(i, 1)} className="rounded-md p-2 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="เลื่อนลง"><ArrowDown size={16} /></button>
                <button type="button" onClick={() => setExs((xs) => xs.filter((x) => x.key !== ex.key))} className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red" aria-label={`ลบ ${ex.name || "ท่านี้"}`}><Trash2 size={16} /></button>
              </div>
              <ExerciseHint lib={library} value={ex.name} onPick={(n) => upd(ex.key, { name: n })} />
              <div className="mt-2 grid grid-cols-4 gap-2 pl-7">
                {([["sets", "เซ็ต", "number"], ["reps", "ครั้ง", "text"], ["weight_kg", "กก.", "number"], ["rest_seconds", "พัก (วิ)", "number"]] as const).map(([f, label, type]) => (
                  <Label key={f}>
                    <span className="text-xs font-normal text-muted">{label}</span>
                    <Input type={type} inputMode={type === "number" ? "decimal" : undefined} min={type === "number" ? 0 : undefined} step={f === "weight_kg" ? "0.5" : undefined} value={ex[f]} onChange={(e) => upd(ex.key, { [f]: e.target.value })} className="num px-2" />
                  </Label>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-[96px_1fr] gap-2 pl-7">
                <Input value={ex.tempo} onChange={(e) => upd(ex.key, { tempo: e.target.value })} placeholder="Tempo" aria-label="Tempo" className="num px-2" />
                <Input value={ex.notes} onChange={(e) => upd(ex.key, { notes: e.target.value })} placeholder="คิวการเล่น" aria-label="หมายเหตุท่า" />
              </div>
            </li>
          ))}
        </ol>
      )}
      {!rest && (
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setExs((xs) => [...xs, blank()])}>
          <Plus size={16} aria-hidden /> เพิ่มท่า
        </Button>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-4 accent-[var(--brand)]" /> แจ้งลูกค้าทางแชท
        </label>
        <FormError message={error} />
        <Button type="button" onClick={save} disabled={busy || (!rest && !exs.some((e) => e.name.trim()))}>{busy ? "กำลังบันทึก…" : "บันทึกวันนี้"}</Button>
      </div>
    </div>
  );
}
