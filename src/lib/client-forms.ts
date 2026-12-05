/**
 * Trainer forms filled in the app (README 6.67; pure, tested in client-forms.test.ts). The paper forms of
 * lib/tool-forms.ts become fields: every blank gets a key "section.field[.item|.row.col]" and an answer is text or the
 * options ticked. Only keys the form has, and only its own options, are kept; anything else from the browser is dropped.
 */
import { FORMS, type Field, type FormDef, type Section } from "@/lib/tool-forms";

export type Answer = string | string[];
export type Answers = Record<string, Answer>;
export const YES = "ใช่", NO = "ไม่ใช่";
const MAX = { line: 300, lines: 2000, cell: 200 } as const;

export const IN_APP_FORMS = FORMS.filter((f) => f.inApp !== false);
export const inAppForm = (key: string) => IN_APP_FORMS.find((f) => f.key === key) ?? null;
/** does the paper ask the client to sign? then signing is asked by default */
export const asksClientSign = (f: FormDef) => f.sections.some((s) => s.fields.some((x) => x.t === "sign" && x.who.some((w) => w.fill === "client")));

/** who fills a blank in the app (README 6.71): the trainer before sending, the client, or someone on paper (a doctor) */
export type Who = "client" | "trainer" | "other";
export const fieldBy = (s: Section, x: Field): Who =>
  s.by ?? ("by" in x && x.by ? x.by : x.t === "line" && x.fill && x.fill !== "client" ? "trainer" : "client");

type Slot = ({ key: string; kind: "text"; max: number } | { key: string; kind: "multi"; options: string[] } | { key: string; kind: "one"; options: string[] }) & { by: Who };
/** every blank of the form, or only the ones one side fills */
export function slots(f: FormDef, who?: Who): Slot[] {
  const all = allSlots(f);
  return who ? all.filter((x) => x.by === who) : all.filter((x) => x.by !== "other");
}
function allSlots(f: FormDef): Slot[] {
  const out: Slot[] = [];
  f.sections.forEach((s, si) => s.fields.forEach((x: Field, fi) => {
    const k = `${si}.${fi}`, by = fieldBy(s, x);
    if (x.t === "line") out.push({ key: k, kind: "text", max: MAX.line, by });
    else if (x.t === "lines") out.push({ key: k, kind: "text", max: MAX.lines, by });
    else if (x.t === "check") out.push({ key: k, kind: "multi", options: x.options, by });
    else if (x.t === "yesno") x.items.forEach((_, ii) => out.push({ key: `${k}.${ii}`, kind: "one", options: [YES, NO], by }));
    else if (x.t === "table") for (let r = 0; r < x.rows; r++) x.cols.forEach((_, c) => { if (!(c === 0 && x.first)) out.push({ key: `${k}.${r}.${c}`, kind: "text", max: MAX.cell, by }); });
  }));
  return out;
}

/** the answers from a submitted form (field names "a:<key>"); blanks left out. With who: only that side's blanks
 * (the client can't overwrite what the trainer filled, and the other way round) */
export function parseAnswers(f: FormDef, getAll: (name: string) => string[], who?: Who): Answers {
  const out: Answers = {};
  for (const s of slots(f, who)) {
    const vals = getAll(`a:${s.key}`).map((v) => String(v).trim()).filter(Boolean);
    if (!vals.length) continue;
    if (s.kind === "text") out[s.key] = vals[0].slice(0, s.max);
    else if (s.kind === "one") { if (s.options.includes(vals[0])) out[s.key] = vals[0]; }
    else { const picked = s.options.filter((o) => vals.includes(o)); if (picked.length) out[s.key] = picked; }
  }
  return out;
}

/** how much of the form has an answer (for the trainer's list) */
export function answeredShare(f: FormDef, a: Answers) {
  const all = slots(f);
  return all.length ? Math.round((all.filter((s) => a[s.key] != null).length / all.length) * 100) : 100;
}

/** the trainer fills part of it, or signs it, before it goes to the client (README 6.71) */
export const trainerSigns = (f: FormDef) => f.sections.some((s) => s.fields.some((x) => x.t === "sign" && x.who.some((w) => w.fill === "trainer")));
export const trainerPart = (f: FormDef) => slots(f, "trainer").length > 0 || trainerSigns(f);
/** nothing for the client to write: they read it and sign */
export const signOnly = (f: FormDef) => {
  const named = new Set<string>();
  f.sections.forEach((s, si) => s.fields.forEach((x, fi) => { if (x.t === "line" && x.fill === "client") named.add(`${si}.${fi}`); }));
  return slots(f, "client").every((x) => named.has(x.key)); // only their name, filled in from their profile
};
