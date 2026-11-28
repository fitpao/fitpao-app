/**
 * The shared exercise library (pure; tested in exercises.test.ts). The built-in list plus every exercise a trainer
 * typed that wasn't there yet (migration 20261127000000_exercise_library.sql, add_exercises()). Names match ignoring
 * case, spaces and punctuation — the same rule as exercise_key() in the database — so "lat pull-down" is Lat Pulldown.
 */
import { EXERCISE_LIBRARY } from "@/lib/constants";

/** names to offer (built-in order first, then trainers' additions A–Z) and every known spelling → the name to use */
export interface ExerciseLib { names: string[]; alias: Record<string, string> }

export const exKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9ก-๙]+/g, "");
export const tidyName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);

/** a name other trainers will see: 2–60 characters, Thai or English letters, numbers, a little punctuation; no links or phone numbers */
export function checkExerciseName(raw: string): string | null {
  const s = tidyName(raw);
  if (exKey(s).length < 2) return "ชื่อท่าสั้นเกินไป";
  if (raw.trim().length > 60) return "ชื่อท่ายาวเกิน 60 ตัวอักษร";
  if (/https?:|www\.|@|\d{9,}/i.test(s)) return "ชื่อท่าใส่ลิงก์ เบอร์โทร หรืออีเมลไม่ได้";
  if (!/^[a-zA-Z0-9ก-๛ .,'’()/&+×-]+$/.test(s)) return "ชื่อท่าใช้ได้เฉพาะตัวอักษรไทย อังกฤษ ตัวเลข และ - ( ) / &";
  return null;
}

/** the library before the database answers (or before the migration is run) */
export const builtinLib = (): ExerciseLib => ({ names: [...EXERCISE_LIBRARY], alias: Object.fromEntries(EXERCISE_LIBRARY.map((n) => [exKey(n), n])) });

/** rows from exercise_library → names to offer and aliases (a merged name points to the kept one) */
export function libFromRows(rows: { name: string; key: string; status: string; target?: string | null }[]): ExerciseLib {
  const lib = builtinLib();
  const extra: string[] = [];
  for (const r of rows) {
    if (r.status === "hidden") { if (r.target) lib.alias[r.key] = r.target; continue; }
    if (!lib.alias[r.key]) extra.push(r.name);
    lib.alias[r.key] = lib.alias[r.key] ?? r.name;
  }
  lib.names.push(...extra.sort((a, b) => a.localeCompare(b, "th")));
  return lib;
}

export const matchExercise = (lib: ExerciseLib, name: string) => (exKey(name) ? lib.alias[exKey(name)] ?? null : null);
/** the library's spelling when it knows the name, otherwise the name tidied */
export const canonical = (lib: ExerciseLib, name: string) => matchExercise(lib, name) ?? tidyName(name);

function distance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** close names, for "did you mean …?" */
export function similarExercises(lib: ExerciseLib, name: string, n = 3): string[] {
  const k = exKey(name);
  if (k.length < 3) return [];
  return lib.names
    .map((x) => ({ x, kx: exKey(x) }))
    .filter(({ kx }) => kx !== k && (kx.includes(k) || k.includes(kx) || (k.length >= 5 && distance(k, kx) <= 2)))
    .sort((a, b) => distance(k, a.kx) - distance(k, b.kx))
    .slice(0, n)
    .map(({ x }) => x);
}
