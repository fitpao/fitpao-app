/**
 * The trainer's fitness test at the gym (browser-safe; tested in promo.test.ts). Starting bands are general examples
 * for adults, the same for everyone; change them here (e.g. by age and sex) when the real set is decided.
 * Resting pulse and blood pressure are a pre-test screen only, never a diagnosis.
 */
export type TestKey = "pushup" | "plank" | "reach" | "step";
export type Band = "good" | "ok" | "work";
export const TESTS: { key: TestKey; label: string; unit: string; hint: string; bands: [number, number]; higherBetter: boolean; min: number; max: number }[] = [
  { key: "pushup", label: "Push-up ต่อเนื่อง", unit: "ครั้ง", hint: "นับครั้งที่ฟอร์มถูก", bands: [10, 25], higherBetter: true, min: 0, max: 300 },
  { key: "plank", label: "Plank", unit: "วินาที", hint: "จนฟอร์มเสีย", bands: [45, 90], higherBetter: true, min: 0, max: 1800 },
  { key: "reach", label: "นั่งงอตัว (sit-and-reach)", unit: "ซม.", hint: "เทียบปลายเท้า + = เลยปลายเท้า", bands: [0, 10], higherBetter: true, min: -50, max: 60 },
  { key: "step", label: "Step test 3 นาที ชีพจรหลังจบ 1 นาที", unit: "ครั้ง/นาที", hint: "ต่ำ = หัวใจฟื้นตัวเร็ว", bands: [100, 120], higherBetter: false, min: 40, max: 220 },
];
export const BAND_LABEL: Record<Band, string> = { good: "ดี", ok: "พอใช้", work: "ต้องพัฒนา" };
const RANK: Record<Band, number> = { work: 0, ok: 1, good: 2 };

export function testBand(key: TestKey, v: number | null | undefined): Band | null {
  if (v == null || !Number.isFinite(v)) return null;
  const t = TESTS.find((x) => x.key === key)!;
  const [lo, hi] = t.bands;
  if (t.higherBetter) return v >= hi ? "good" : v >= lo ? "ok" : "work";
  return v <= lo ? "good" : v <= hi ? "ok" : "work";
}
export const POSTURE = ["เข่าบิดเข้าตอนย่อ", "ส้นเท้ายก", "ลำตัวโน้มไปหน้ามาก", "แขนตกไปด้านหน้า", "หลังแอ่น", "สะโพกเอียงข้าง"];
/** a general pre-test screen (not a diagnosis): skip hard tests today and suggest seeing a doctor */
export const bpFlag = (sys: number | null | undefined, dia: number | null | undefined) => (sys != null && sys >= 160) || (dia != null && dia >= 100);

export type TestRow = { day: string } & Partial<Record<TestKey, number | null>>;
/** tests that moved up a band from one test day to the next */
export function improvedTests(prev: TestRow, next: TestRow) {
  return TESTS.filter((t) => {
    const p = testBand(t.key, prev[t.key]), n = testBand(t.key, next[t.key]);
    return p && n && RANK[n] > RANK[p];
  }).map((t) => t.label);
}
/** every retest (oldest first) where at least one test moved up a band */
export function retestUps(rows: TestRow[]) {
  const a = [...rows].sort((x, y) => x.day.localeCompare(y.day));
  const out: { day: string; tests: string[] }[] = [];
  for (let i = 1; i < a.length; i++) {
    const up = improvedTests(a[i - 1], a[i]);
    if (up.length) out.push({ day: a[i].day, tests: up });
  }
  return out;
}

/** what the trainer typed, as numbers in range (empty → null); errors name the field */
export function readTest(raw: Record<string, string>) {
  const num = (s: string | undefined, lo: number, hi: number, label: string) => {
    const t = (s ?? "").trim();
    if (!t) return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${label}: ${lo}–${hi}`);
    return n;
  };
  const vitals = { rhr: num(raw.rhr, 30, 220, "ชีพจรขณะพัก"), sys: num(raw.sys, 60, 260, "ความดันตัวบน"), dia: num(raw.dia, 30, 160, "ความดันตัวล่าง") };
  const tests = Object.fromEntries(TESTS.map((t) => [t.key, num(raw[t.key], t.min, t.max, t.label)])) as Record<TestKey, number | null>;
  (["pushup", "plank", "step", "rhr", "sys", "dia"] as const).forEach((k) => {
    const v = k in tests ? tests[k as TestKey] : vitals[k as "rhr" | "sys" | "dia"];
    if (v != null && !Number.isInteger(v)) throw new Error("ใส่เป็นจำนวนเต็ม (ยกเว้นนั่งงอตัว)");
  });
  if (Object.values(tests).every((v) => v == null) && vitals.rhr == null && vitals.sys == null) throw new Error("ใส่ผลอย่างน้อย 1 รายการ");
  return { ...vitals, ...tests };
}
