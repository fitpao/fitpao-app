/**
 * What the client gets ready before a session at the gym (README 6.59). Three layers, joined in this order:
 *   1. the app's list (DEFAULT_PREP), used while the trainer hasn't set their own;
 *   2. the trainer's own list for every session (onsite_profiles.prep);
 *   3. what the trainer asks for this one session (onsite_sessions.prep_extra), from PREP_PRESETS or their own words.
 * The client ticks them (onsite_sessions.prep_done) and the trainer sees how many are ready. Pure; tests in session-prep.test.ts.
 */

export const DEFAULT_PREP = ["ชุดออกกำลังกาย", "รองเท้าผ้าใบ", "ขวดน้ำ", "ผ้าเช็ดตัว", "ทานเบาๆ ก่อน 1–2 ชม."] as const;

/** one tap for the trainer: things often asked for one session */
export const PREP_PRESETS = [
  "งดอาหารหนัก 2 ชม. ก่อนวัดผล",
  "งดกาแฟก่อนวัดผล",
  "รองเท้าพื้นแบน (วันฝึกขา)",
  "เสื้อพอดีตัว (ดูท่าได้ชัด)",
  "ชุดว่ายน้ำ",
  "เสื่อโยคะ",
  "ถุงมือยกน้ำหนัก",
  "บันทึกอาหาร 3 วันล่าสุด",
] as const;

export const PREP_ITEM_MAX = 60;
export const PREP_BASE_MAX = 10;
export const PREP_EXTRA_MAX = 6;

/** trimmed, one space between words, not empty, at most PREP_ITEM_MAX characters, no repeats, at most `max` items */
export function cleanPrep(raw: readonly unknown[], max: number): string[] {
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const t = r.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, PREP_ITEM_MAX).trim();
    if (!t || out.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** lines typed in a box → items */
export const prepLines = (text: string, max: number) => cleanPrep(text.split(/\r?\n/), max);

/** fromTrainer: the trainer chose it (their list or an ask) · extra: asked for this one session */
export interface PrepItem { label: string; fromTrainer: boolean; extra: boolean }

/** the list for one session: the trainer's list (or the app's), then this session's extras (marked) */
export function prepFor(base: readonly string[] | null | undefined, extra: readonly string[] | null | undefined): PrepItem[] {
  const start = base?.length ? base : DEFAULT_PREP;
  const items: PrepItem[] = cleanPrep([...start], PREP_BASE_MAX).map((label) => ({ label, fromTrainer: !!base?.length, extra: false }));
  for (const label of cleanPrep([...(extra ?? [])], PREP_EXTRA_MAX)) {
    if (!items.some((i) => i.label.toLowerCase() === label.toLowerCase())) items.push({ label, fromTrainer: true, extra: true });
  }
  return items;
}

/** how many of the list the client has ticked (a tick for something no longer on the list doesn't count) */
export function prepProgress(items: readonly PrepItem[], done: readonly string[] | null | undefined) {
  const set = new Set((done ?? []).map((d) => d.toLowerCase()));
  const ready = items.filter((i) => set.has(i.label.toLowerCase())).length;
  return { ready, total: items.length, all: items.length > 0 && ready === items.length };
}

/** a tick on or off, kept only for things on the list */
export function toggleDone(items: readonly PrepItem[], done: readonly string[] | null | undefined, label: string, on: boolean): string[] | null {
  const item = items.find((i) => i.label.toLowerCase() === label.toLowerCase());
  if (!item) return null;
  const rest = (done ?? []).filter((d) => d.toLowerCase() !== item.label.toLowerCase() && items.some((i) => i.label.toLowerCase() === d.toLowerCase()));
  return on ? [...rest, item.label] : rest;
}

/** the reminder's line about getting ready: the trainer's asks for this session first, else the short usual one */
export function prepReminder(extra: readonly string[] | null | undefined) {
  const asks = cleanPrep([...(extra ?? [])], PREP_EXTRA_MAX);
  return asks.length ? `เทรนเนอร์ฝากเตรียม: ${asks.join(", ")}` : "เตรียมชุด รองเท้า น้ำ";
}
