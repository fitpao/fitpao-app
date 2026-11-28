"use client";

import { checkExerciseName, matchExercise, similarExercises, type ExerciseLib } from "@/lib/exercises";

/** one <datalist> per page, fed by the shared library */
export const EX_LIST = "exercise-library";
export function ExerciseDatalist({ lib }: { lib: ExerciseLib }) {
  return <datalist id={EX_LIST}>{lib.names.map((n) => <option key={n} value={n} />)}</datalist>;
}

/** under an exercise name: "did you mean …?" for close names, and a note that a new name joins the shared library on save */
export function ExerciseHint({ lib, value, onPick }: { lib: ExerciseLib; value: string; onPick: (name: string) => void }) {
  if (!value.trim() || matchExercise(lib, value)) return null;
  const bad = checkExerciseName(value);
  if (bad) return <p className="mt-1 text-xs text-red">{bad}</p>;
  const near = similarExercises(lib, value);
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
      {near.length > 0 && (
        <>
          หมายถึง
          {near.map((n) => (
            <button key={n} type="button" onClick={() => onPick(n)} className="rounded-full border border-line px-2 py-0.5 text-ink hover:bg-surface-2">{n}</button>
          ))}
          ไหม? ถ้าไม่ใช่
        </>
      )}
      <span className="font-medium text-brand-ink">ท่าใหม่ จะเพิ่มเข้าคลังกลางเมื่อบันทึก</span>
    </p>
  );
}

/** snap a typed name to the library's spelling when the input loses focus */
export const snapName = (lib: ExerciseLib, value: string) => matchExercise(lib, value) ?? value;
