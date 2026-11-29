"use client";

import { useMemo, useState, useTransition } from "react";
import { ChevronDown, Copy, Moon, Plus, Trash2 } from "lucide-react";
import { createProgram } from "@/actions/workouts";
import { PERIOD_LABELS } from "@/lib/constants";
import type { ExerciseLib } from "@/lib/exercises";
import { ExerciseDatalist, ExerciseHint, EX_LIST, snapName } from "@/components/trainer/exercise-hint";
import { dateRange, formatThaiDate, periodEndDate } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";
import type { PlanPeriod } from "@/types/db";

interface ExerciseDraft {
  key: string;
  name: string;
  sets: string;
  reps: string;
  weight_kg: string;
  rest_seconds: string;
  tempo: string;
  notes: string;
}
interface DayDraft {
  date: string;
  title: string;
  notes: string;
  is_rest_day: boolean;
  exercises: ExerciseDraft[];
}

const uid = () => Math.random().toString(36).slice(2, 10);
const newExercise = (): ExerciseDraft => ({
  key: uid(),
  name: "",
  sets: "3",
  reps: "8-12",
  weight_kg: "",
  rest_seconds: "90",
  tempo: "",
  notes: "",
});
const emptyDay = (date: string): DayDraft => ({ date, title: "", notes: "", is_rest_day: false, exercises: [] });
const cloneDay = (src: DayDraft, date: string): DayDraft => ({
  ...src,
  date,
  exercises: src.exercises.map((e) => ({ ...e, key: uid() })),
});
const toNum = (v: string) => (v.trim() === "" ? null : Number(v));

/** A draft to start from (e.g. generated from the client's intake); every field stays editable */
export interface ProgramDraft {
  title: string;
  notes: string;
  days: { date: string; title: string; notes: string; is_rest_day: boolean; exercises: { name: string; sets: number; reps: string; rest_seconds: number | null; notes: string }[] }[];
}

export function ProgramBuilder({ clientId, clientName, defaultStart, initial, library }: { clientId: string; clientName: string; defaultStart: string; initial?: ProgramDraft; library: ExerciseLib }) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [period, setPeriod] = useState<PlanPeriod>("weekly");
  const [startDate, setStartDate] = useState(defaultStart);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [days, setDays] = useState<DayDraft[]>(() => {
    const byDate = new Map((initial?.days ?? []).map((d) => [d.date, d]));
    return dateRange(defaultStart, periodEndDate(defaultStart, "weekly")).map((date) => {
      const d = byDate.get(date);
      if (!d) return emptyDay(date);
      return {
        date, title: d.title, notes: d.notes, is_rest_day: d.is_rest_day,
        exercises: d.exercises.map((e) => ({ ...newExercise(), name: e.name, sets: String(e.sets), reps: e.reps, rest_seconds: e.rest_seconds == null ? "" : String(e.rest_seconds), notes: e.notes })),
      };
    });
  });
  const [open, setOpen] = useState<string | null>(defaultStart);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const endDate = periodEndDate(startDate, period);

  // เปลี่ยนช่วงเวลา → สร้างวันใหม่ โดยเก็บข้อมูลวันที่ซ้ำกันไว้
  function regenerate(nextStart: string, nextPeriod: PlanPeriod) {
    const byDate = new Map(days.map((d) => [d.date, d]));
    setDays(dateRange(nextStart, periodEndDate(nextStart, nextPeriod)).map((date) => byDate.get(date) ?? emptyDay(date)));
    setOpen(nextStart);
  }

  const updateDay = (date: string, patch: Partial<DayDraft>) =>
    setDays((prev) => prev.map((d) => (d.date === date ? { ...d, ...patch } : d)));
  const updateExercise = (date: string, key: string, patch: Partial<ExerciseDraft>) =>
    setDays((prev) =>
      prev.map((d) => (d.date === date ? { ...d, exercises: d.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) } : d)),
    );

  function copyFirstWeek() {
    setDays((prev) => prev.map((d, i) => (i < 7 ? d : cloneDay(prev[i % 7], d.date))));
  }

  const filledDays = useMemo(() => days.filter((d) => d.is_rest_day || d.exercises.length > 0), [days]);

  function submit() {
    setError(null);
    const payload = {
      client_id: clientId,
      title,
      period,
      start_date: startDate,
      end_date: endDate,
      notes,
      // ส่งเฉพาะวันที่มีข้อมูล วันที่ว่างไว้จะไม่สร้าง workout
      days: filledDays.map((d) => ({
        date: d.date,
        title: d.is_rest_day ? d.title || "Rest day" : d.title,
        notes: d.notes,
        is_rest_day: d.is_rest_day,
        exercises: d.is_rest_day
          ? []
          : d.exercises
              .filter((e) => e.name.trim())
              .map((e) => ({
                name: e.name.trim(),
                sets: Number(e.sets) || 1,
                reps: e.reps.trim(),
                weight_kg: toNum(e.weight_kg),
                rest_seconds: toNum(e.rest_seconds),
                tempo: e.tempo.trim(),
                notes: e.notes.trim(),
              })),
      })),
    };
    startTransition(async () => {
      const res = await createProgram(payload);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <ExerciseDatalist lib={library} />

      <section className="grid gap-4 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 md:grid-cols-2">
        <Label>
          ชื่อโปรแกรม
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น Hypertrophy Block A" />
        </Label>
        <div className="grid grid-cols-2 gap-3">
          <Label>
            รอบโปรแกรม
            <Select
              value={period}
              onChange={(e) => {
                const p = e.target.value as PlanPeriod;
                setPeriod(p);
                regenerate(startDate, p);
              }}
            >
              {(Object.keys(PERIOD_LABELS) as PlanPeriod[]).map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </option>
              ))}
            </Select>
          </Label>
          <Label>
            วันเริ่ม
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setStartDate(e.target.value);
                regenerate(e.target.value, period);
              }}
            />
          </Label>
        </div>
        <Label hint={`ลูกค้า: ${clientName}`}>
          หมายเหตุถึงลูกค้า
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="เป้าหมายของ block นี้ การวอร์มอัพ ฯลฯ" />
        </Label>
        <div className="self-end text-sm text-muted">
          <p>
            {formatThaiDate(startDate, "short")} ถึง {formatThaiDate(endDate, "short")}{" "}
            <span className="num">({days.length} วัน)</span>
          </p>
          {period === "monthly" && (
            <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={copyFirstWeek}>
              <Copy size={14} /> ใช้ 7 วันแรกซ้ำทั้งเดือน
            </Button>
          )}
        </div>
      </section>

      <ol className="flex flex-col gap-2">
        {days.map((day, i) => {
          const isOpen = open === day.date;
          const weekHeader = period === "monthly" && i % 7 === 0;
          return (
            <li key={day.date}>
              {weekHeader && <h3 className="mt-3 mb-2 text-sm font-semibold text-muted">สัปดาห์ที่ {i / 7 + 1}</h3>}
              <div className={`rounded-[16px] border bg-surface ${isOpen ? "border-brand" : "border-line"}`}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : day.date)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <span className="w-20 shrink-0">
                    <span className="block text-sm font-medium">{formatThaiDate(day.date, "weekday")}</span>
                    <span className="block text-xs text-muted">{formatThaiDate(day.date, "dayMonth")}</span>
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px]">
                    {day.is_rest_day ? (
                      <span className="inline-flex items-center gap-1.5 text-muted">
                        <Moon size={14} /> วันพัก
                      </span>
                    ) : day.exercises.length ? (
                      <>
                        <span className="font-medium">{day.title || "ไม่มีชื่อ"}</span>
                        <span className="text-muted"> {day.exercises.length} ท่า</span>
                      </>
                    ) : (
                      <span className="text-muted">ยังไม่ได้กำหนด</span>
                    )}
                  </span>
                  <ChevronDown size={18} className={`text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>

                {isOpen && (
                  <div className="flex flex-col gap-4 border-t border-line px-4 py-4">
                    <div className="flex flex-wrap items-end gap-3">
                      <Label>
                        ชื่อวัน
                        <Input
                          value={day.title}
                          onChange={(e) => updateDay(day.date, { title: e.target.value })}
                          placeholder="Push / Lower A / Full body"
                          className="w-56"
                        />
                      </Label>
                      <label className="flex h-10 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={day.is_rest_day}
                          onChange={(e) => updateDay(day.date, { is_rest_day: e.target.checked })}
                          className="size-4 accent-[var(--brand)]"
                        />
                        วันพัก
                      </label>
                      {filledDays.some((d) => d.date !== day.date) && (
                        <Select
                          aria-label="คัดลอกจากวันอื่น"
                          className="w-auto"
                          value=""
                          onChange={(e) => {
                            const src = days.find((d) => d.date === e.target.value);
                            if (src) setDays((prev) => prev.map((d) => (d.date === day.date ? cloneDay(src, d.date) : d)));
                          }}
                        >
                          <option value="">คัดลอกจากวัน…</option>
                          {filledDays
                            .filter((d) => d.date !== day.date)
                            .map((d) => (
                              <option key={d.date} value={d.date}>
                                {formatThaiDate(d.date, "dayMonth")} {d.is_rest_day ? "(พัก)" : d.title}
                              </option>
                            ))}
                        </Select>
                      )}
                    </div>

                    {!day.is_rest_day && (
                      <>
                        <ul className="flex flex-col gap-3">
                          {day.exercises.map((ex, idx) => (
                            <li key={ex.key} className="rounded-md border border-line bg-surface-2 p-3">
                              <div className="flex items-center gap-2">
                                <span className="num w-5 text-sm text-muted">{idx + 1}</span>
                                <Input
                                  list={EX_LIST}
                                  value={ex.name}
                                  onChange={(e) => updateExercise(day.date, ex.key, { name: e.target.value })}
                                  onBlur={() => snapName(library, ex.name) !== ex.name && updateExercise(day.date, ex.key, { name: snapName(library, ex.name) })}
                                  placeholder="พิมพ์หรือเลือกท่า"
                                  aria-label="ชื่อท่า"
                                  autoComplete="off"
                                  maxLength={60}
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDay(day.date, { exercises: day.exercises.filter((e) => e.key !== ex.key) })
                                  }
                                  className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red"
                                  aria-label={`ลบ ${ex.name || "ท่านี้"}`}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                              <ExerciseHint lib={library} value={ex.name} onPick={(n) => updateExercise(day.date, ex.key, { name: n })} />
                              <div className="mt-2 grid grid-cols-4 gap-2 pl-7">
                                {(
                                  [
                                    ["sets", "เซ็ต", "number"],
                                    ["reps", "ครั้ง", "text"],
                                    ["weight_kg", "กก. (ไม่ใส่ก็ได้)", "number"],
                                    ["rest_seconds", "พัก (วินาที)", "number"],
                                  ] as const
                                ).map(([field, label, type]) => (
                                  <Label key={field}>
                                    <span className="text-xs font-normal text-muted">{label}</span>
                                    <Input
                                      type={type}
                                      inputMode={type === "number" ? "decimal" : undefined}
                                      min={type === "number" ? 0 : undefined}
                                      step={field === "weight_kg" ? "0.5" : undefined}
                                      value={ex[field]}
                                      placeholder={field === "rest_seconds" ? "90" : undefined}
                                      onChange={(e) => updateExercise(day.date, ex.key, { [field]: e.target.value })}
                                      className="num px-2"
                                    />
                                  </Label>
                                ))}
                              </div>
                              <div className="mt-2 grid grid-cols-[96px_1fr] gap-2 pl-7">
                                <Input
                                  value={ex.tempo}
                                  onChange={(e) => updateExercise(day.date, ex.key, { tempo: e.target.value })}
                                  placeholder="Tempo"
                                  aria-label="Tempo"
                                  className="num px-2"
                                />
                                <Input
                                  value={ex.notes}
                                  onChange={(e) => updateExercise(day.date, ex.key, { notes: e.target.value })}
                                  placeholder="คิวการเล่น เช่น เก็บสะบัก ลงช้า 3 วิ"
                                  aria-label="หมายเหตุท่า"
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="self-start"
                          onClick={() => updateDay(day.date, { exercises: [...day.exercises, newExercise()] })}
                        >
                          <Plus size={16} /> เพิ่มท่า
                        </Button>
                      </>
                    )}
                    <Label>
                      หมายเหตุของวัน
                      <Input
                        value={day.notes}
                        onChange={(e) => updateDay(day.date, { notes: e.target.value })}
                        placeholder={day.is_rest_day ? "เช่น เดิน 8,000 ก้าว ยืดเหยียด 15 นาที" : "เช่น วอร์มอัพ 10 นาทีก่อนเริ่ม"}
                      />
                    </Label>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
        <p className="text-sm text-muted">
          กำหนดแล้ว <span className="num font-medium text-ink">{filledDays.length}</span> จาก {days.length} วัน
        </p>
        <FormError message={error} />
        <Button type="button" onClick={submit} disabled={pending || !title.trim() || filledDays.length === 0} data-tour="save-program">
          {pending ? "กำลังบันทึก…" : "บันทึกและส่งให้ลูกค้า"}
        </Button>
      </div>
    </div>
  );
}
