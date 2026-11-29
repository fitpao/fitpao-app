"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Plus, Timer, X } from "lucide-react";
import { checkInWorkout, deleteSetLog, saveSetLog, undoCheckIn } from "@/actions/workouts";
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

interface Rest {
  until: number;
  total: number;
  /** what comes after the rest, e.g. "Back Squat เซ็ต 3" */
  next: string | null;
}

/** short beep made in the page (no sound file), unlocked by the ✓ tap so phones allow it */
function beeper() {
  let ctx: AudioContext | null = null;
  return {
    unlock() {
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!ctx && AC) ctx = new AC();
        void ctx?.resume();
      } catch {}
    },
    beep() {
      try {
        if (!ctx) return;
        [0, 0.28].forEach((at) => {
          const o = ctx!.createOscillator();
          const g = ctx!.createGain();
          o.frequency.value = 880;
          g.gain.setValueAtTime(0.0001, ctx!.currentTime + at);
          g.gain.exponentialRampToValueAtTime(0.25, ctx!.currentTime + at + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, ctx!.currentTime + at + 0.22);
          o.connect(g).connect(ctx!.destination);
          o.start(ctx!.currentTime + at);
          o.stop(ctx!.currentTime + at + 0.24);
        });
      } catch {}
    },
  };
}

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
  const [rest, setRest] = useState<Rest | null>(null);
  const [restDone, setRestDone] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const sound = useRef<ReturnType<typeof beeper> | null>(null);
  const restKey = `fp-rest-${workout.id}`;
  const [error, setError] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(workout.workout_checkins?.rating ?? null);
  const [note, setNote] = useState(workout.workout_checkins?.client_note ?? "");
  const [pending, startTransition] = useTransition();
  const checkin = workout.workout_checkins;

  // a rest that was running keeps running after a reload or a trip to another page
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(restKey) ?? "null") as Rest | null;
      if (saved && saved.until > Date.now()) setRest(saved);
    } catch {}
  }, [restKey]);

  // นาฬิกาจับเวลาพักระหว่างเซ็ต (counts from the end time, so it stays right when the phone sleeps)
  useEffect(() => {
    try {
      if (rest) sessionStorage.setItem(restKey, JSON.stringify(rest));
      else sessionStorage.removeItem(restKey);
    } catch {}
    if (!rest) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= rest.until) {
        setRest(null);
        setRestDone(true);
        navigator.vibrate?.([300, 120, 300]);
        sound.current?.beep();
      }
    }, 250);
    return () => clearInterval(t);
  }, [rest, restKey]);

  useEffect(() => {
    if (!restDone) return;
    const t = setTimeout(() => setRestDone(false), 4000);
    return () => clearTimeout(t);
  }, [restDone]);

  function startRest(seconds: number, next: string | null) {
    setRestDone(false);
    setNow(Date.now());
    setRest({ until: Date.now() + seconds * 1000, total: seconds, next });
  }

  const nudgeRest = (by: number) =>
    setRest((r) => (r ? { ...r, until: Math.max(Date.now() + 1000, r.until + by * 1000), total: Math.max(1, r.total + by) } : r));

  /** the first set still open after this one (rest in this exercise, else the next exercise) */
  function nextAfter(exId: string, n: number): string | null {
    const list = workout.workout_exercises;
    const i = list.findIndex((e) => e.id === exId);
    for (let k = i; k < list.length; k++) {
      const open = sets[list[k].id].find((s) => !s.saved && (k > i || s.set_number !== n));
      if (open) return `${list[k].name} เซ็ต ${open.set_number}`;
    }
    for (let k = 0; k < i; k++) {
      const open = sets[list[k].id].find((s) => !s.saved);
      if (open) return `${list[k].name} เซ็ต ${open.set_number}`;
    }
    return null;
  }

  const patchSet = (exId: string, n: number, patch: Partial<SetDraft>) =>
    setSets((prev) => ({ ...prev, [exId]: prev[exId].map((s) => (s.set_number === n ? { ...s, ...patch } : s)) }));

  // กด ✓ อีกครั้งบนเซ็ตที่บันทึกแล้ว = ยกเลิกเซ็ตนั้น (กดผิด)
  function unsave(exId: string, s: SetDraft) {
    setError(null);
    patchSet(exId, s.set_number, { saved: false });
    setRest(null);
    startTransition(async () => {
      const res = await deleteSetLog(exId, s.set_number);
      if (!res.ok) {
        patchSet(exId, s.set_number, { saved: true });
        setError(res.error);
      }
    });
  }

  // กด ✓ โดยไม่กรอก = ทำตามที่โค้ชกำหนด (ใช้น้ำหนักและเรปตัวแรกของช่วง เช่น "8-10" → 8)
  // กรอกเองได้ทุกเซ็ต เช่น วันนี้ยกไม่ไหว ลดน้ำหนักลง — โค้ชเห็นทั้งที่สั่งและที่ทำจริง
  function save(exId: string, s: SetDraft, restSeconds: number | null, prescribedWeight: number | null, prescribedReps: string) {
    setError(null);
    if (!sound.current) sound.current = beeper();
    sound.current.unlock();
    const next = nextAfter(exId, s.set_number);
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
      } else if (restSeconds && next) {
        startRest(restSeconds, next);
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
    <div className={`flex flex-col gap-4 ${rest || restDone ? "pb-32 md:pb-28" : ""}`}>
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
                {ex.weight_kg != null ? <Badge>{formatKg(ex.weight_kg)}</Badge> : <Badge>น้ำหนักเลือกเองได้</Badge>}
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
                      placeholder={ex.weight_kg != null ? String(ex.weight_kg) : "กก."}
                      onChange={(e) => patchSet(ex.id, s.set_number, { weight: e.target.value, saved: false })}
                      aria-label={`น้ำหนักเซ็ต ${s.set_number}${ex.weight_kg != null ? ` (โค้ชกำหนด ${ex.weight_kg} กก.)` : ""}`}
                      className={`num h-11 w-full min-w-0 rounded-md border px-2 text-center text-lg ${
                        s.saved ? "border-green bg-green-soft" : "border-line bg-surface-2"
                      } ${s.weight !== "" && ex.weight_kg != null && Number(s.weight) !== Number(ex.weight_kg) ? "font-semibold text-brand-ink" : ""}`}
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
                      onClick={() => (s.saved ? unsave(ex.id, s) : save(ex.id, s, ex.rest_seconds, ex.weight_kg, ex.reps))}
                      data-tour={editable && idx === 0 && s.set_number === 1 ? "set" : undefined}
                      aria-label={s.saved ? `ยกเลิกเซ็ต ${s.set_number}` : `บันทึกเซ็ต ${s.set_number}`}
                      aria-pressed={s.saved}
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
              {editable && idx === 0 && (
                <p className="mt-2 text-xs text-muted">
                  เล่นตามโค้ชกด ✓ ได้เลย · ถ้ายกจริงไม่เท่าที่กำหนด แก้ตัวเลขก่อนกด ✓ · กด ✓ ซ้ำเพื่อยกเลิกเซ็ต
                </p>
              )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      {rest && (
        <div
          className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md overflow-hidden rounded-[18px] bg-[#321574] text-white shadow-[0_18px_40px_-12px_rgba(50,21,116,0.7)] md:bottom-6"
          role="timer"
          aria-label="เวลาพัก"
        >
          <div className="flex items-center gap-3 px-4 pt-3">
            <Timer size={22} className="shrink-0 text-lime" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-xs opacity-80">พักก่อนเซ็ตถัดไป</p>
              {rest.next && <p className="truncate text-sm font-medium">ถัดไป: {rest.next}</p>}
            </div>
            <span className="num text-4xl font-bold tabular-nums">{formatSeconds(Math.max(0, Math.ceil((rest.until - now) / 1000)))}</span>
          </div>
          <div className="flex items-center gap-2 px-4 pb-3 pt-2">
            <button type="button" onClick={() => nudgeRest(-15)} className="num h-10 flex-1 rounded-full bg-white/12 text-sm font-semibold hover:bg-white/20">−15 วิ</button>
            <button type="button" onClick={() => nudgeRest(15)} className="num h-10 flex-1 rounded-full bg-white/12 text-sm font-semibold hover:bg-white/20">+15 วิ</button>
            <button type="button" onClick={() => setRest(null)} className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-full bg-lime text-sm font-semibold text-[#17172b]">
              <X size={16} aria-hidden /> ข้ามพัก
            </button>
          </div>
          <div className="h-1 bg-white/15">
            <div className="h-full bg-lime transition-[width] duration-300" style={{ width: `${Math.min(100, Math.max(0, (1 - (rest.until - now) / (rest.total * 1000)) * 100))}%` }} />
          </div>
        </div>
      )}
      {restDone && !rest && (
        <div role="status" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-[18px] bg-lime px-4 py-3 font-semibold text-[#17172b] shadow-lg md:bottom-6">
          <Timer size={20} aria-hidden /> หมดเวลาพัก ไปเซ็ตต่อไปได้เลย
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
