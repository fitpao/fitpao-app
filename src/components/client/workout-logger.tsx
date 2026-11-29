"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Plus, Timer, X } from "lucide-react";
import { checkInWorkout, saveSetLog, undoCheckIn } from "@/actions/workouts";
import { formatDateTime } from "@/lib/dates";
import { formatKg, formatSeconds } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { FormError, Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/misc";
import type { WorkoutWithExercises } from "@/types/db";

interface SetDraft {
  set_number: number;
  weight: string;
  reps: string;
  saved: boolean;
}

const FEEL = ["เบามาก", "เบา", "พอดี", "หนัก", "หนักสุด"];

function initialSets(ex: WorkoutWithExercises["workout_exercises"][number]): SetDraft[] {
  const count = Math.max(ex.sets, ...ex.set_logs.map((l) => l.set_number));
  return Array.from({ length: count }, (_, i) => {
    const log = ex.set_logs.find((l) => l.set_number === i + 1);
    return {
      set_number: i + 1,
      weight: log?.weight_kg != null ? String(log.weight_kg) : "",
      reps: log?.reps != null ? String(log.reps) : "",
      saved: !!log,
    };
  });
}

export function WorkoutLogger({ workout, editable }: { workout: WorkoutWithExercises; editable: boolean }) {
  const [sets, setSets] = useState<Record<string, SetDraft[]>>(() =>
    Object.fromEntries(workout.workout_exercises.map((ex) => [ex.id, initialSets(ex)])),
  );
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(workout.workout_checkins?.rating ?? null);
  const [note, setNote] = useState(workout.workout_checkins?.client_note ?? "");
  const [pending, startTransition] = useTransition();
  const checkin = workout.workout_checkins;

  // นาฬิกาจับเวลาพักระหว่างเซ็ต
  useEffect(() => {
    if (!rest) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= rest.until) {
        setRest(null);
        navigator.vibrate?.([200, 100, 200]);
      }
    }, 250);
    return () => clearInterval(t);
  }, [rest]);

  const patchSet = (exId: string, n: number, patch: Partial<SetDraft>) =>
    setSets((prev) => ({ ...prev, [exId]: prev[exId].map((s) => (s.set_number === n ? { ...s, ...patch } : s)) }));

  // กด ✓ โดยไม่กรอก = ทำตามที่โค้ชกำหนด (ใช้น้ำหนักและเรปตัวแรกของช่วง เช่น "8-10" → 8)
  function save(exId: string, s: SetDraft, restSeconds: number | null, prescribedWeight: number | null, prescribedReps: string) {
    setError(null);
    const weight = s.weight === "" ? prescribedWeight : Number(s.weight);
    const reps = s.reps === "" ? parseInt(prescribedReps, 10) || null : Number(s.reps);
    patchSet(exId, s.set_number, {
      saved: true,
      weight: weight != null ? String(weight) : "",
      reps: reps != null ? String(reps) : "",
    });
    startTransition(async () => {
      const res = await saveSetLog({ workout_exercise_id: exId, set_number: s.set_number, reps, weight_kg: weight, rpe: null });
      if (!res.ok) {
        patchSet(exId, s.set_number, { saved: false });
        setError(res.error);
      } else if (restSeconds) {
        setNow(Date.now());
        setRest({ until: Date.now() + restSeconds * 1000, total: restSeconds });
      }
    });
  }

  function finish() {
    setError(null);
    startTransition(async () => {
      const res = await checkInWorkout(workout.id, rating, note);
      if (!res.ok) setError(res.error);
    });
  }

  const totalSets = Object.values(sets).flat();
  const doneSets = totalSets.filter((s) => s.saved).length;

  return (
    <div className="flex flex-col gap-4">
      {workout.notes && <p className="rounded-md bg-brand-soft px-3 py-2 text-sm text-ink">{workout.notes}</p>}

      <ol className="flex flex-col gap-3">
        {workout.workout_exercises.map((ex, idx) => (
          <li key={ex.id} className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)]">
            <div className="px-4 pt-3">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-display text-lg font-semibold">
                  <span className="num mr-2 text-muted">{idx + 1}</span>
                  {ex.name}
                </h3>
                <span className="num shrink-0 text-[15px] font-medium">
                  {ex.sets} × {ex.reps}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Badge>{formatKg(ex.weight_kg)}</Badge>
                {ex.rest_seconds ? <Badge>พัก {formatSeconds(ex.rest_seconds)}</Badge> : null}
                {ex.tempo ? <Badge>Tempo {ex.tempo}</Badge> : null}
              </div>
              {ex.notes && <p className="mt-2 text-sm text-muted">{ex.notes}</p>}
            </div>

            <div className="mt-3 border-t border-line px-4 py-3">
              <div className="max-w-md">
              <div className="mb-1.5 grid grid-cols-[36px_minmax(0,1fr)_minmax(0,1fr)_48px] gap-2 text-xs text-muted">
                <span>เซ็ต</span>
                <span>กก.</span>
                <span>ครั้ง</span>
                <span className="sr-only">บันทึก</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {sets[ex.id].map((s) => (
                  <li key={s.set_number} className="grid grid-cols-[36px_minmax(0,1fr)_minmax(0,1fr)_48px] items-center gap-2">
                    <span className="num text-center font-semibold text-muted">{s.set_number}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.5"
                      min={0}
                      disabled={!editable}
                      value={s.weight}
                      placeholder={ex.weight_kg != null ? String(ex.weight_kg) : "-"}
                      onChange={(e) => patchSet(ex.id, s.set_number, { weight: e.target.value, saved: false })}
                      aria-label={`น้ำหนักเซ็ต ${s.set_number}`}
                      className={`num h-11 w-full min-w-0 rounded-md border px-2 text-center text-lg ${
                        s.saved ? "border-green bg-green-soft" : "border-line bg-surface-2"
                      }`}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      disabled={!editable}
                      value={s.reps}
                      placeholder={ex.reps}
                      onChange={(e) => patchSet(ex.id, s.set_number, { reps: e.target.value, saved: false })}
                      aria-label={`จำนวนครั้งเซ็ต ${s.set_number}`}
                      className={`num h-11 w-full min-w-0 rounded-md border px-2 text-center text-lg ${
                        s.saved ? "border-green bg-green-soft" : "border-line bg-surface-2"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() => save(ex.id, s, ex.rest_seconds, ex.weight_kg, ex.reps)}
                      data-tour={editable && idx === 0 && s.set_number === 1 ? "set" : undefined}
                      aria-label={`บันทึกเซ็ต ${s.set_number}`}
                      className={`flex h-11 items-center justify-center rounded-md disabled:opacity-40 ${
                        s.saved ? "bg-green text-on-accent" : "border border-line text-muted hover:border-green hover:text-green"
                      }`}
                    >
                      <Check size={20} strokeWidth={2.5} />
                    </button>
                  </li>
                ))}
              </ul>
              {editable && (
                <button
                  type="button"
                  onClick={() =>
                    setSets((prev) => ({
                      ...prev,
                      [ex.id]: [...prev[ex.id], { set_number: prev[ex.id].length + 1, weight: "", reps: "", saved: false }],
                    }))
                  }
                  className="mt-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
                >
                  <Plus size={14} /> เพิ่มเซ็ต
                </button>
              )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      {rest && (
        <div className="sticky bottom-20 z-10 flex items-center gap-3 rounded-[16px] bg-ink px-4 py-3 text-bg md:bottom-4" role="timer">
          <Timer size={20} aria-hidden />
          <span className="flex-1 text-sm">พักก่อนเซ็ตถัดไป</span>
          <span className="num text-2xl font-semibold">{formatSeconds(Math.max(0, (rest.until - now) / 1000))}</span>
          <button type="button" onClick={() => setRest(null)} className="rounded-md p-1.5 opacity-80 hover:opacity-100" aria-label="ข้ามการพัก">
            <X size={18} />
          </button>
        </div>
      )}

      {/* เช็คอินจบการฝึก */}
      <section className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
        {checkin ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-green">ฝึกเสร็จแล้ว</p>
              <p className="text-sm text-muted">
                เช็คอิน {formatDateTime(checkin.completed_at)}
                {checkin.rating ? ` รู้สึก${FEEL[checkin.rating - 1]}` : ""}
              </p>
            </div>
            {editable && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => startTransition(async () => void (await undoCheckIn(workout.id)))}
              >
                ยกเลิกเช็คอิน
              </Button>
            )}
          </div>
        ) : editable ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold">จบการฝึก</h3>
              <span className="num text-sm text-muted">
                {doneSets}/{totalSets.length} เซ็ต
              </span>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm text-muted">วันนี้รู้สึกหนักแค่ไหน</legend>
              <div className="grid grid-cols-5 gap-1.5">
                {FEEL.map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setRating(i + 1)}
                    aria-pressed={rating === i + 1}
                    className={`rounded-md border py-2 text-xs ${
                      rating === i + 1 ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line text-muted"
                    }`}
                  >
                    <span className="num block text-base font-semibold">{i + 1}</span>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="บอกโค้ช เช่น เข่าซ้ายตึงตอน Squat เซ็ตสุดท้าย"
              aria-label="ข้อความถึงโค้ช"
            />
            <Button variant="success" size="lg" onClick={finish} disabled={pending} data-tour="checkin">
              <Check size={18} /> เช็คอินว่าทำเสร็จแล้ว
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted">บันทึกผลได้ตั้งแต่วันที่ถึงกำหนด</p>
        )}
        <div className="mt-2">
          <FormError message={error} />
        </div>
      </section>
    </div>
  );
}
