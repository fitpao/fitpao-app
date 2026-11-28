/**
 * What was done in a session at the gym (README 6.45): the trainer types one line per exercise —
 * "Back Squat 60x10, 70x8, 80x6" — and the client gets a recap with sets, the weight moved and new bests.
 * Pure: tests in session-log.test.ts.
 */
export interface LogSet { kg: number | null; reps: number | null }
export interface LogEx { name: string; sets: LogSet[] }

// a set: "60x10", "60 x 10", "60kg×10", "x12" (body weight), "3x10@60" (3 sets of 10 at 60 kg)
const SET = /^(?:(\d{1,3}(?:\.\d{1,2})?)\s*(?:kg|กก\.?)?\s*)?[x×]\s*(\d{1,3})$/i;
const MULTI = /^(\d{1,2})\s*[x×]\s*(\d{1,3})\s*@\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:kg|กก\.?)?$/i;

/** one exercise line → its name and sets; null when the line has no sets */
export function parseLine(line: string): LogEx | null {
  const t = line.trim().replace(/\s+/g, " ");
  if (!t) return null;
  // the sets start at the first token that looks like a set
  const m = t.match(/^(.*?)\s+((?:\d|[x×]).*)$/);
  if (!m) return null;
  const name = m[1].trim().replace(/[:\-–]$/, "").trim();
  if (!name || name.length > 60) return null;
  const sets: LogSet[] = [];
  for (const part of m[2].split(/[,،;]/).map((x) => x.trim()).filter(Boolean)) {
    const multi = part.match(MULTI);
    if (multi) {
      for (let i = 0; i < Math.min(10, Number(multi[1])); i++) sets.push({ kg: Number(multi[3]), reps: Number(multi[2]) });
      continue;
    }
    const s = part.match(SET);
    if (!s) return null;
    sets.push({ kg: s[1] ? Number(s[1]) : null, reps: Number(s[2]) });
  }
  return sets.length && sets.length <= 20 ? { name, sets } : null;
}

/** the whole box: every line must read, at most 30 exercises */
export function parseLog(text: string): { log: LogEx[]; error?: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 30) return { log: [], error: "ใส่ได้ไม่เกิน 30 ท่า" };
  const log: LogEx[] = [];
  for (const l of lines) {
    const e = parseLine(l);
    if (!e) return { log: [], error: `อ่านบรรทัดนี้ไม่ออก: “${l.slice(0, 40)}” ใช้รูปแบบ ชื่อท่า 60x10, 70x8` };
    log.push(e);
  }
  return { log };
}

/** back to the text the trainer edits */
export const logText = (log: LogEx[] | null | undefined) => (log ?? []).map((e) => `${e.name} ${e.sets.map((s) => `${s.kg ?? ""}x${s.reps ?? ""}`).join(", ")}`).join("\n");

const top = (e: LogEx) => Math.max(0, ...e.sets.map((s) => s.kg ?? 0));
/** the recap: counts, the weight moved, and new bests against the client's earlier sessions */
export function recapOf(log: LogEx[], earlier: LogEx[][]) {
  const sets = log.reduce((n, e) => n + e.sets.length, 0);
  const volume = Math.round(log.reduce((n, e) => n + e.sets.reduce((m, s) => m + (s.kg ?? 0) * (s.reps ?? 0), 0), 0));
  const bests: { name: string; kg: number; before: number }[] = [];
  for (const e of log) {
    const kg = top(e);
    const prev = earlier.flat().filter((x) => x.name.toLowerCase() === e.name.toLowerCase()).map(top);
    if (kg && prev.length && kg > Math.max(...prev)) bests.push({ name: e.name, kg, before: Math.max(...prev) });
  }
  return { exercises: log.length, sets, volume, bests };
}
