/**
 * จองประจำทุกสัปดาห์ (README 6.45): the client picks days and a time ("จ. พฤ. 18:00"); the app books every one it
 * can (the trainer's open times in the booking window) and each new day that opens, until the pack is used up or
 * ends. A week the trainer isn't free is skipped, never moved to another time on its own. Pure: tests in
 * standing.test.ts.
 */
import { bangkok } from "@/lib/onsite";

export interface Pick { dow: number; time: string }
export const DOW_TH = ["", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
export const pickOf = (t: number): Pick => { const b = bangkok(t); return { dow: b.dow, time: hhmm(b.minute) }; };
export const pickKey = (p: Pick) => `${p.dow}-${p.time}`;

/** "จ. พฤ. 18:00 · ส. 09:00" */
export function pickText(picks: Pick[]) {
  const byTime = new Map<string, number[]>();
  for (const p of picks) byTime.set(p.time, [...(byTime.get(p.time) ?? []), p.dow]);
  return [...byTime].sort(([a], [b]) => a.localeCompare(b)).map(([t, ds]) => `${ds.sort((a, b) => a - b).map((d) => DOW_TH[d]).join(" ")} ${t}`).join(" · ");
}

/** the weekly times to pick from: each day of the week and time the trainer has open in the window */
export function weeklyOptions(starts: number[]): Pick[] {
  const seen = new Map<string, Pick>();
  for (const t of starts) { const p = pickOf(t); seen.set(pickKey(p), p); }
  return [...seen.values()].sort((a, b) => a.dow - b.dow || a.time.localeCompare(b.time));
}

/** which open times a rule books now: earliest first, at most what the pack has left (one a day for a monthly plan) */
export function planWeekly(starts: number[], picks: Pick[], left: number, oneADay = false): number[] {
  const want = new Set(picks.map(pickKey));
  const out: number[] = [];
  const days = new Set<string>();
  for (const t of [...starts].sort((a, b) => a - b)) {
    if (out.length >= left) break;
    if (!want.has(pickKey(pickOf(t)))) continue;
    const d = bangkok(t).date;
    if (oneADay && days.has(d)) continue;
    days.add(d);
    out.push(t);
  }
  return out;
}

/** picks sent from the form ("1-18:00"), checked: at most 4, a weekday and a time on the hour or half hour */
export function parsePicks(raw: string[]): Pick[] | null {
  const out: Pick[] = [];
  for (const r of raw) {
    const m = /^([1-7])-([01]\d|2[0-3]):(00|30)$/.exec(r);
    if (!m) return null;
    const p = { dow: Number(m[1]), time: `${m[2]}:${m[3]}` };
    if (!out.some((x) => x.dow === p.dow)) out.push(p);
  }
  return out.length >= 1 && out.length <= 4 ? out : null;
}
