/**
 * PAR-Q+ kept once, checked before each session at the gym (pure; tested in health-check.test.ts).
 *
 * The client answers once and the answers stay. Before a session the trainer reads what is on file and asks
 * "anything new since last time?": no change → recorded with the session; a change → the client updates it in the
 * app (health facts are always the client's own words), and the trainer sees what changed.
 * PAR-Q+ is valid for 12 months: after that the client reviews the saved answers and confirms, no retyping.
 * Migration 20261126000000_health_checks.sql.
 */
import { INJURY_AREAS, type InjuryArea } from "@/lib/intake";

export const HEALTH_VALID_DAYS = 365;
const PARQ_SHORT = ["โรคหัวใจ/ความดันสูง", "เจ็บหน้าอก", "เวียนศีรษะ/หมดสติ", "โรคเรื้อรังอื่น", "ทานยาโรคเรื้อรัง", "กระดูก ข้อ กล้ามเนื้อ", "แพทย์ให้ออกกำลังภายใต้การดูแล"];

/** the client_intakes columns this needs */
export interface HealthRow {
  parq: boolean[]; condition_tags: string[]; conditions: string | null; medications: string | null; surgeries: string | null; pregnant: boolean;
  injuries: { area: InjuryArea; note?: string }[];
  health_done_at: string | null; health_confirmed_at?: string | null; submitted_at?: string | null;
  health_ask_at?: string | null; health_ask_by?: string | null; health_ask_note?: string | null;
  screening_level?: string | null; clearance_received_at?: string | null; status?: string | null;
}
export const HEALTH_COLS = "client_id, parq, condition_tags, conditions, medications, surgeries, pregnant, injuries, health_done_at, health_confirmed_at, submitted_at, health_ask_at, health_ask_by, health_ask_note, screening_level, clearance_received_at, status";

const latest = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null;

/** where the client's health answers stand for training today; blocker = why the session can't start yet */
export function healthState(r: HealthRow | null | undefined, now = Date.now()) {
  const done = !!r?.health_done_at;
  const checkedAt = done ? latest(r!.health_confirmed_at, r!.health_done_at) : null;
  const ageDays = checkedAt ? Math.floor((now - Date.parse(checkedAt)) / 86_400_000) : null;
  const expired = ageDays != null && ageDays > HEALTH_VALID_DAYS;
  const asked = !!r?.health_ask_at;
  // a plan the coach approved means the doctor's note was seen (approve_intake checks it)
  const clearance = done && r!.screening_level === "clearance" && !r!.clearance_received_at && r!.status !== "approved";
  const blocker = !done ? "ลูกค้ายังไม่ได้ทำแบบประเมินสุขภาพ (PAR-Q+) ในแอป"
    : clearance ? "ตาม PAR-Q+ ต้องมีใบรับรองแพทย์ก่อน"
    : asked ? "รอลูกค้าอัปเดตข้อมูลสุขภาพในแอป"
    : expired ? "ครบ 12 เดือนแล้ว ให้ลูกค้าทบทวนคำตอบเดิมในแอปก่อน (PAR-Q+ ใช้ได้ไม่เกิน 12 เดือน)"
    : null;
  return { done, checkedAt, ageDays, expired, asked, clearance, canTrain: !blocker, blocker };
}

const injuryText = (x: { area: InjuryArea; note?: string }) => `${INJURY_AREAS[x.area] ?? x.area}${x.note?.trim() ? ` (${x.note.trim()})` : ""}`;

/** what is on file, in short lines for the trainer (as the client wrote it; no emergency contact, files or diet) */
export function healthSummary(r: HealthRow) {
  return {
    parq: r.parq.map((v, i) => (v ? `ข้อ ${i + 1} ${PARQ_SHORT[i]}` : "")).filter(Boolean),
    conditions: [...(r.condition_tags ?? []), (r.conditions ?? "").trim()].filter(Boolean).join(", "),
    medications: (r.medications ?? "").trim(),
    injuries: (r.injuries ?? []).map(injuryText),
    surgeries: /^(ไม่มี|ไม่เคย|-)/.test((r.surgeries ?? "").trim()) ? "" : (r.surgeries ?? "").trim(),
    pregnant: !!r.pregnant,
  };
}

/** what changed between the saved answers and the new ones, in words (empty the first time or when nothing did) */
export function healthChanges(prev: HealthRow | null | undefined, next: HealthRow): string[] {
  if (!prev?.health_done_at) return [];
  const out: string[] = [];
  next.parq.forEach((v, i) => { if (!!prev.parq[i] !== !!v) out.push(`PAR-Q ข้อ ${i + 1} ${PARQ_SHORT[i]}: ${prev.parq[i] ? "ใช่" : "ไม่ใช่"} → ${v ? "ใช่" : "ไม่ใช่"}`); });
  const added = (a: string[], b: string[]) => b.filter((x) => !a.includes(x));
  for (const t of added(prev.condition_tags ?? [], next.condition_tags ?? [])) out.push(`เพิ่มโรคประจำตัว: ${t}`);
  for (const t of added(next.condition_tags ?? [], prev.condition_tags ?? [])) out.push(`เอาออก: ${t}`);
  const txt = (v: string | null | undefined) => (v ?? "").trim();
  if (txt(prev.conditions) !== txt(next.conditions)) out.push(`รายละเอียดโรค: ${txt(next.conditions) || "(ลบออก)"}`);
  if (txt(prev.medications) !== txt(next.medications)) out.push(`ยาที่ทาน: ${txt(next.medications) || "(ไม่มีแล้ว)"}`);
  const inj = (x: HealthRow) => (x.injuries ?? []).map(injuryText);
  for (const t of added(inj(prev), inj(next))) out.push(`อาการบาดเจ็บใหม่: ${t}`);
  for (const t of added(inj(next), inj(prev))) out.push(`หายแล้ว/เอาออก: ${t}`);
  if (txt(prev.surgeries) !== txt(next.surgeries)) out.push(`การผ่าตัด: ${txt(next.surgeries) || "-"}`);
  if (!!prev.pregnant !== !!next.pregnant) out.push(next.pregnant ? "ตั้งครรภ์หรือคลอดภายใน 12 เดือน" : "ไม่ได้ตั้งครรภ์แล้ว");
  return out.map((x) => x.slice(0, 300)).slice(0, 40);
}

export const CHECK_LABEL: Record<string, string> = { done: "ทำ PAR-Q+ ครั้งแรก", update: "ลูกค้าอัปเดต", confirm: "ยืนยันว่าเหมือนเดิม", ask: "ขอให้ลูกค้าอัปเดต", clearance: "ได้รับใบรับรองแพทย์" };
