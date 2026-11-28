// Athlete health monitoring: blood-test markers against general reference ranges, blood-pressure categories, and alerts.
// Ranges are general adult references; the lab's own reference range on the report takes precedence.
// The platform never suggests drugs or doses — prescriptions are recorded by the athlete, the coach only comments.
import { addDays, daysBetween, toLocalISODate } from "@/lib/dates";

export type Sex = "male" | "female";
export type Marker = "hct" | "hb" | "tc" | "hdl" | "ldl" | "tg" | "alt" | "ast" | "ggt" | "cr" | "egfr" | "fbs" | "a1c" | "testo" | "e2" | "psa";

export type LabResult = { id: string; client_id: string; test_date: string; lab_name: string | null; note: string | null; file_path: string | null; created_at: string } & {
  [K in Marker]: number | null;
};
export interface BpLog { id: string; client_id: string; measured_at: string; sys: number; dia: number; pulse: number | null; note: string | null }
export type MedRoute = "oral" | "injection" | "topical" | "other";
export interface MedEntry {
  id: string; client_id: string; name: string; dose: string | null; frequency: string | null; route: MedRoute;
  start_date: string; end_date: string | null; prescriber: string | null; note: string | null; created_at: string; updated_at: string;
}
export interface MedNote { id: string; med_id: string; client_id: string; author_id: string; body: string; ask: boolean; resolved_at: string | null; created_at: string }

export const ROUTE_LABEL: Record<MedRoute, string> = { oral: "กิน", injection: "ฉีด", topical: "ทา/แปะ", other: "อื่น ๆ" };

export type Group = "blood" | "lipid" | "liver" | "kidney" | "sugar" | "hormone";
export const GROUPS: Record<Group, string> = { blood: "เลือด", lipid: "ไขมันในเลือด", liver: "ตับ", kidney: "ไต", sugar: "น้ำตาล", hormone: "ฮอร์โมน" };
const ADVICE: Record<Group, string> = {
  blood: "เลือดข้นเพิ่มความเสี่ยงลิ่มเลือด ดื่มน้ำให้พอ และแจ้งแพทย์ผู้ดูแล",
  lipid: "เพิ่มคาร์ดิโอ เลือกไขมันดี ลดของทอด และแจ้งแพทย์ผู้ดูแล",
  liver: "งดแอลกอฮอล์ ตรวจซ้ำโดยงดฝึกหนัก 48 ชม. ก่อนเจาะเลือด และแจ้งแพทย์",
  kidney: "ดื่มน้ำให้พอ ตรวจซ้ำ คนกล้ามเนื้อมากหรือทานครีเอทีนค่ามักสูงกว่าปกติ ให้แพทย์ประเมิน",
  sugar: "ลดน้ำตาลและแป้งขัดขาว และปรึกษาแพทย์",
  hormone: "อยู่นอกช่วงอ้างอิงทั่วไป แจ้งแพทย์ผู้ดูแล",
};

interface Def {
  label: string; short: string; unit: string; group: Group; step: string;
  /** normal range per sex; null = no bound on that side */
  ref: (sex: Sex) => [number | null, number | null] | null;
  /** at or beyond this the alert is red */
  red?: (sex: Sex) => { hi?: number; lo?: number };
  male?: boolean;
}
export const MARKERS: Record<Marker, Def> = {
  hct: { label: "Hematocrit", short: "Hct", unit: "%", group: "blood", step: "0.1", ref: (s) => (s === "male" ? [40, 50] : [36, 46]), red: (s) => ({ hi: s === "male" ? 54 : 50 }) },
  hb: { label: "Hemoglobin", short: "Hb", unit: "g/dL", group: "blood", step: "0.1", ref: (s) => (s === "male" ? [13.5, 17.5] : [12, 15.5]), red: (s) => ({ hi: s === "male" ? 18.5 : 16.5 }) },
  tc: { label: "Cholesterol รวม", short: "TC", unit: "mg/dL", group: "lipid", step: "1", ref: () => [null, 199], red: () => ({ hi: 240 }) },
  hdl: { label: "HDL", short: "HDL", unit: "mg/dL", group: "lipid", step: "1", ref: (s) => [s === "male" ? 40 : 50, null], red: () => ({ lo: 30 }) },
  ldl: { label: "LDL", short: "LDL", unit: "mg/dL", group: "lipid", step: "1", ref: () => [null, 129], red: () => ({ hi: 160 }) },
  tg: { label: "Triglyceride", short: "TG", unit: "mg/dL", group: "lipid", step: "1", ref: () => [null, 149], red: () => ({ hi: 200 }) },
  alt: { label: "ALT (SGPT)", short: "ALT", unit: "U/L", group: "liver", step: "1", ref: (s) => [null, s === "male" ? 41 : 33], red: (s) => ({ hi: (s === "male" ? 41 : 33) * 3 }) },
  ast: { label: "AST (SGOT)", short: "AST", unit: "U/L", group: "liver", step: "1", ref: (s) => [null, s === "male" ? 40 : 32], red: (s) => ({ hi: (s === "male" ? 40 : 32) * 3 }) },
  ggt: { label: "GGT", short: "GGT", unit: "U/L", group: "liver", step: "1", ref: (s) => [null, s === "male" ? 61 : 36], red: (s) => ({ hi: (s === "male" ? 61 : 36) * 3 }) },
  cr: { label: "Creatinine", short: "Cr", unit: "mg/dL", group: "kidney", step: "0.01", ref: (s) => (s === "male" ? [0.7, 1.3] : [0.5, 1.1]), red: (s) => ({ hi: s === "male" ? 1.6 : 1.4 }) },
  egfr: { label: "eGFR", short: "eGFR", unit: "mL/min", group: "kidney", step: "1", ref: () => [90, null], red: () => ({ lo: 60 }) },
  fbs: { label: "น้ำตาลขณะอดอาหาร", short: "FBS", unit: "mg/dL", group: "sugar", step: "1", ref: () => [70, 99], red: () => ({ hi: 126 }) },
  a1c: { label: "HbA1c", short: "A1c", unit: "%", group: "sugar", step: "0.1", ref: () => [null, 5.6], red: () => ({ hi: 6.5 }) },
  testo: { label: "Testosterone", short: "Testo", unit: "ng/dL", group: "hormone", step: "1", ref: (s) => (s === "male" ? [264, 916] : [15, 70]) },
  e2: { label: "Estradiol (E2)", short: "E2", unit: "pg/mL", group: "hormone", step: "1", ref: (s) => (s === "male" ? [10, 40] : null) },
  psa: { label: "PSA", short: "PSA", unit: "ng/mL", group: "hormone", step: "0.01", ref: () => [null, 4], red: () => ({ hi: 4 }), male: true },
};
export const MARKER_ORDER = Object.keys(MARKERS) as Marker[];
export const markersFor = (sex: Sex) => MARKER_ORDER.filter((m) => !MARKERS[m].male || sex === "male");
/** Highest value accepted (same as the database check): catches typos and misread units */
export const MARKER_MAX: Record<Marker, number> = {
  hct: 80, hb: 30, tc: 1500, hdl: 300, ldl: 1000, tg: 10000, alt: 10000, ast: 10000, ggt: 10000, cr: 30, egfr: 200, fbs: 2000, a1c: 25, testo: 5000, e2: 5000, psa: 5000,
};

export type Status = "ok" | "high" | "low";
export type Tone = "green" | "yellow" | "red";
export function status(m: Marker, v: number, sex: Sex): { s: Status; tone: Tone } {
  const d = MARKERS[m];
  const ref = d.ref(sex);
  const red = d.red?.(sex) ?? {};
  if (!ref) return { s: "ok", tone: "green" };
  const [lo, hi] = ref;
  if (hi != null && v > hi) return { s: "high", tone: red.hi != null && v >= red.hi ? "red" : "yellow" };
  if (lo != null && v < lo) return { s: "low", tone: red.lo != null && v < red.lo ? "red" : "yellow" };
  return { s: "ok", tone: "green" };
}
export function refText(m: Marker, sex: Sex) {
  const r = MARKERS[m].ref(sex);
  if (!r) return "แล้วแต่ช่วงรอบเดือน";
  const [lo, hi] = r;
  if (lo != null && hi != null) return `${lo}–${hi}`;
  if (lo != null) return `≥ ${lo}`;
  if (Number.isInteger(hi)) return hi! % 10 === 9 ? `< ${hi! + 1}` : `≤ ${hi}`;
  return `< ${(hi! + 0.1).toFixed(1)}`;
}
export const STATUS_WORD: Record<Status, string> = { ok: "ปกติ", high: "สูง", low: "ต่ำ" };

// ---------------------------------------------------------------- blood pressure (ACC/AHA categories)
export type BpCat = "normal" | "elevated" | "stage1" | "stage2" | "crisis";
export const BP_CAT: Record<BpCat, { label: string; tone: Tone; advice: string }> = {
  normal: { label: "ปกติ", tone: "green", advice: "" },
  elevated: { label: "สูงกว่าปกติเล็กน้อย", tone: "yellow", advice: "ลดเกลือ คุมน้ำหนัก และวัดซ้ำทุกเช้า" },
  stage1: { label: "ความดันสูงระดับ 1", tone: "yellow", advice: "ลดเกลือและคาเฟอีน วัดเช้าและเย็นทุกวัน ถ้าเกิน 140/90 ต่อเนื่องให้พบแพทย์" },
  stage2: { label: "ความดันสูงระดับ 2", tone: "red", advice: "พบแพทย์ เลี่ยงการยกหนักแบบกลั้นหายใจ (Valsalva) จนกว่าจะคุมได้" },
  crisis: { label: "สูงวิกฤต", tone: "red", advice: "หยุดออกกำลังกายและพบแพทย์ทันที ถ้ามีเจ็บหน้าอก ปวดหัวรุนแรง หรือตามัว ให้ไปห้องฉุกเฉิน" },
};
export function bpCat(sys: number, dia: number): BpCat {
  if (sys >= 180 || dia >= 120) return "crisis";
  if (sys >= 140 || dia >= 90) return "stage2";
  if (sys >= 130 || dia >= 80) return "stage1";
  if (sys >= 120) return "elevated";
  return "normal";
}
/** Average of readings in the last 7 days, else the latest reading */
export function bpRecent(bps: Pick<BpLog, "measured_at" | "sys" | "dia">[], today: string) {
  const sorted = [...bps].sort((a, b) => a.measured_at.localeCompare(b.measured_at));
  if (!sorted.length) return null;
  const week = sorted.filter((b) => toLocalISODate(b.measured_at) >= addDays(today, -6));
  const use = week.length ? week : [sorted[sorted.length - 1]];
  const sys = Math.round(use.reduce((a, b) => a + b.sys, 0) / use.length);
  const dia = Math.round(use.reduce((a, b) => a + b.dia, 0) / use.length);
  return { sys, dia, n: use.length, averaged: week.length > 1, cat: bpCat(sys, dia), last: sorted[sorted.length - 1] };
}

// ---------------------------------------------------------------- alerts
export interface Alert { key: string; tone: "red" | "yellow"; title: string; detail: string; advice: string }
export const LAB_EVERY_DAYS = 84; // re-test about every 12 weeks
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));

/** labs sorted oldest → newest */
export function athleteAlerts(labs: LabResult[], bps: Pick<BpLog, "measured_at" | "sys" | "dia">[], sex: Sex, today: string): Alert[] {
  const out: Alert[] = [];
  const latest = [...labs].sort((a, b) => a.test_date.localeCompare(b.test_date)).at(-1);
  if (latest) {
    const byGroup = new Map<Group, { tone: "red" | "yellow"; parts: string[] }>();
    for (const m of markersFor(sex)) {
      const raw = latest[m];
      if (raw == null) continue;
      const v = Number(raw);
      const st = status(m, v, sex);
      if (st.tone === "green") continue;
      const g = MARKERS[m].group;
      const cur = byGroup.get(g) ?? { tone: "yellow" as const, parts: [] };
      if (st.tone === "red") cur.tone = "red";
      cur.parts.push(`${MARKERS[m].short} ${fmt(v)} ${MARKERS[m].unit} (${STATUS_WORD[st.s]})`);
      byGroup.set(g, cur);
    }
    byGroup.forEach((v, g) =>
      out.push({
        key: `lab-${g}`, tone: v.tone, title: `${GROUPS[g]}ผิดปกติ`, detail: v.parts.join(" · "),
        advice: v.tone === "red" && g === "blood" ? "เกินเกณฑ์ที่ควรพบแพทย์ ดื่มน้ำให้พอ งดคาร์ดิโอหนักจนกว่าแพทย์ประเมิน" : ADVICE[g],
      }),
    );
  }
  const bp = bpRecent(bps, today);
  if (bp && bp.cat !== "normal") {
    const c = BP_CAT[bp.cat];
    out.push({ key: "bp", tone: c.tone === "red" ? "red" : "yellow", title: c.label, detail: `${bp.averaged ? `เฉลี่ย 7 วัน (${bp.n} ครั้ง)` : "ครั้งล่าสุด"} ${bp.sys}/${bp.dia} mmHg`, advice: c.advice });
  }
  if (!latest) out.push({ key: "lab-none", tone: "yellow", title: "ยังไม่มีผลเลือด", detail: "ควรตรวจก่อนเริ่มโปรแกรมเพื่อใช้เป็นค่าตั้งต้น", advice: "ตรวจ CBC ไขมัน ตับ ไต น้ำตาล และฮอร์โมน แล้วบันทึกที่นี่" });
  else if (daysBetween(latest.test_date, today) > LAB_EVERY_DAYS)
    out.push({ key: "lab-due", tone: "yellow", title: "ถึงเวลาตรวจเลือดซ้ำ", detail: `ตรวจล่าสุด ${daysBetween(latest.test_date, today)} วันก่อน`, advice: "ตรวจซ้ำทุก 8–12 สัปดาห์ หรือตามที่แพทย์ผู้ดูแลนัด" });
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "red" ? -1 : 1));
}
