// Client intake → PAR-Q+ screening, energy/macro targets, auto meal plan and auto training program.
// Pure functions (no database, no UI). The database recomputes the screening itself (parq_screen in
// 20261107000000_intake.sql) so the browser can't change it; keep the two rules in step.
import { addDays } from "@/lib/dates";
import type { ClientIntake, MealSlot } from "@/types/db";

const kcalFrom = (p: number, c: number, f: number) => Math.round(p * 4 + c * 4 + f * 9);

// ================================================================ types
export type Sex = "male" | "female";
export type Activity = "sedentary" | "light" | "moderate" | "active" | "very";
export type Goal = "fat_loss" | "recomp" | "muscle_gain" | "health";
export type Experience = "beginner" | "intermediate" | "advanced";
export type Equipment = "gym" | "home" | "bodyweight";
export type InjuryArea = "lowback" | "knee" | "shoulder" | "wrist" | "neck" | "hip" | "ankle";
export type Allergen = "shellfish" | "fish" | "dairy" | "egg" | "peanut" | "treenut" | "soy" | "gluten";
export type Diet = "omni" | "no_pork" | "no_beef" | "pescatarian" | "vegetarian" | "vegan";

export interface BiaResult { device?: string; bmrKcal?: number | null }
export interface Intake {
  clientId: string;
  parq: boolean[]; // 7 answers, true = "ใช่"
  conditions: string; // Q4 detail (free text)
  medications: string; // Q5 detail
  conditionTags: string[];
  surgeries: string;
  pregnant: boolean; // pregnant or gave birth within 12 months
  emergencyName: string;
  emergencyPhone: string;
  allergyOther: string; // allergies outside the 8 common groups, e.g. "มะม่วง"
  consent: boolean;
  healthDoneAt: string; // "" until the health page is saved
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  bodyFatPct: number | null;
  bia: BiaResult | null;
  activity: Activity;
  goal: Goal;
  experience: Experience;
  daysPerWeek: number;
  sessionMin: 45 | 60 | 75;
  equipment: Equipment;
  injuries: { area: InjuryArea; note: string }[];
  diet: Diet;
  allergies: Allergen[];
  dislikes: string;
  mealsPerDay: 3 | 4 | 5;
}

/** The generator's view of a saved intake row (the row must have its goals filled) */
export function fromRow(r: ClientIntake): Intake {
  return {
    clientId: r.client_id, parq: r.parq, conditions: r.conditions ?? "", medications: r.medications ?? "", conditionTags: r.condition_tags,
    surgeries: r.surgeries ?? "", pregnant: r.pregnant, emergencyName: r.emergency_name ?? "", emergencyPhone: r.emergency_phone ?? "",
    allergyOther: r.allergy_other ?? "", consent: !!r.consent_at, healthDoneAt: r.health_done_at ?? "",
    sex: (r.sex ?? "male") as Sex, age: r.age ?? 30, heightCm: Number(r.height_cm ?? 170), weightKg: Number(r.weight_kg ?? 70),
    bodyFatPct: r.body_fat_pct == null ? null : Number(r.body_fat_pct), bia: r.bmr_kcal ? { bmrKcal: r.bmr_kcal } : null,
    activity: (r.activity ?? "light") as Activity, goal: (r.goal ?? "health") as Goal, experience: (r.experience ?? "beginner") as Experience,
    daysPerWeek: r.days_per_week ?? 3, sessionMin: (r.session_min ?? 60) as 45 | 60 | 75, equipment: (r.equipment ?? "gym") as Equipment,
    injuries: r.injuries as Intake["injuries"], diet: (r.diet ?? "omni") as Diet, allergies: r.allergies as Allergen[], dislikes: r.dislikes ?? "",
    mealsPerDay: (r.meals_per_day ?? 4) as 3 | 4 | 5,
  };
}

// ================================================================ labels
export const PARQ_QUESTIONS = [
  "แพทย์เคยบอกว่าคุณเป็นโรคหัวใจ หรือมีความดันโลหิตสูง",
  "คุณรู้สึกเจ็บหน้าอกขณะพัก ขณะทำกิจวัตรประจำวัน หรือขณะออกกำลังกาย",
  "คุณเคยเสียการทรงตัวเพราะเวียนศีรษะ หรือหมดสติภายใน 12 เดือนที่ผ่านมา (ตอบ “ไม่ใช่” ถ้าเวียนหัวจากการหายใจแรงตอนออกกำลังหนัก)",
  "คุณเคยได้รับการวินิจฉัยว่าเป็นโรคเรื้อรังอื่น นอกจากโรคหัวใจหรือความดันสูง",
  "ปัจจุบันคุณทานยาที่แพทย์สั่งสำหรับโรคเรื้อรัง",
  "ปัจจุบัน (หรือภายใน 12 เดือน) คุณมีปัญหากระดูก ข้อต่อ หรือกล้ามเนื้อ/เอ็น ที่อาจแย่ลงถ้าออกกำลังมากขึ้น",
  "แพทย์เคยบอกว่าคุณควรออกกำลังกายภายใต้การดูแลทางการแพทย์เท่านั้น",
];
export const CONDITION_TAGS = ["ความดันโลหิตสูง", "โรคหัวใจ", "เบาหวาน", "ไขมันในเลือดสูง", "หอบหืด", "ไทรอยด์", "โรคไต", "ข้ออักเสบ/รูมาตอยด์", "กระดูกพรุน"];
/** conditions that PAR-Q+ question 1 covers; the rest fall under question 4 */
export const PARQ1_TAGS = ["ความดันโลหิตสูง", "โรคหัวใจ"];
export const ACTIVITY: Record<Activity, { label: string; hint: string; factor: number }> = {
  sedentary: { label: "นั่งทำงานเป็นหลัก", hint: "แทบไม่ได้ออกกำลัง", factor: 1.2 },
  light: { label: "เบา", hint: "ออกกำลัง 1–3 วัน/สัปดาห์", factor: 1.375 },
  moderate: { label: "ปานกลาง", hint: "ออกกำลัง 3–5 วัน/สัปดาห์", factor: 1.55 },
  active: { label: "มาก", hint: "ออกกำลัง 6–7 วัน/สัปดาห์", factor: 1.725 },
  very: { label: "มากที่สุด", hint: "งานใช้แรง + ฝึกหนักทุกวัน", factor: 1.9 },
};
export const GOALS: Record<Goal, { label: string; hint: string; kcalFactor: number; proteinLbm: number; proteinBw: number }> = {
  fat_loss: { label: "ลดไขมัน", hint: "ขาดพลังงาน ~20%", kcalFactor: 0.8, proteinLbm: 2.6, proteinBw: 2.0 },
  recomp: { label: "ลดไขมัน + เพิ่มกล้าม", hint: "ขาดเล็กน้อย ~5%", kcalFactor: 0.95, proteinLbm: 2.4, proteinBw: 1.8 },
  muscle_gain: { label: "เพิ่มกล้ามเนื้อ", hint: "เกิน ~10%", kcalFactor: 1.1, proteinLbm: 2.2, proteinBw: 1.8 },
  health: { label: "สุขภาพทั่วไป", hint: "รักษาน้ำหนัก", kcalFactor: 1.0, proteinLbm: 1.8, proteinBw: 1.4 },
};
export const EXPERIENCE: Record<Experience, string> = { beginner: "เพิ่งเริ่ม (< 6 เดือน)", intermediate: "ฝึกสม่ำเสมอ 6 เดือน–2 ปี", advanced: "มากกว่า 2 ปี" };
export const EQUIPMENT: Record<Equipment, string> = { gym: "ฟิตเนสครบ", home: "ที่บ้าน (ดัมเบล + ยางยืด)", bodyweight: "ไม่มีอุปกรณ์" };
export const INJURY_AREAS: Record<InjuryArea, string> = {
  lowback: "หลังส่วนล่าง", knee: "เข่า", shoulder: "ไหล่", wrist: "ข้อมือ/ศอก", neck: "คอ", hip: "สะโพก", ankle: "ข้อเท้า",
};
export const ALLERGENS: Record<Allergen, string> = {
  shellfish: "กุ้ง ปู หอย", fish: "ปลา", dairy: "นมวัว", egg: "ไข่", peanut: "ถั่วลิสง", treenut: "ถั่วเปลือกแข็ง", soy: "ถั่วเหลือง", gluten: "แป้งสาลี/กลูเตน",
};
export const DIETS: Record<Diet, string> = {
  omni: "ทานได้ทุกอย่าง", no_pork: "ไม่ทานหมู", no_beef: "ไม่ทานเนื้อวัว", pescatarian: "ปลา/อาหารทะเล ไม่ทานเนื้อสัตว์อื่น", vegetarian: "มังสวิรัติ (ทานไข่/นม)", vegan: "วีแกน",
};

// ================================================================ PAR-Q+ screening
export type Screening = { level: "clear" | "adjusted" | "review" | "clearance"; reasons: string[]; autoApply: boolean };
/**
 * Follows PAR-Q+ page 1: all "no" → cleared. Any "yes" needs follow-up; this platform's rules:
 *  Q1 Q2 Q3 Q7 → medical clearance before training (plan is held, trainer approves after clearance)
 *  Q4 Q5       → trainer reviews before the plan goes live
 *  Q6 only     → program auto-adjusts around the injury, trainer is notified
 */
export function screen(i: Pick<Intake, "parq" | "injuries"> & { pregnant?: boolean }): Screening {
  const yes = (n: number) => !!i.parq[n - 1];
  const reasons: string[] = [];
  if (yes(1)) reasons.push("โรคหัวใจหรือความดันโลหิตสูง");
  if (yes(2)) reasons.push("เจ็บหน้าอก");
  if (yes(3)) reasons.push("เวียนศีรษะหรือหมดสติ");
  if (yes(7)) reasons.push("แพทย์ให้ออกกำลังภายใต้การดูแลเท่านั้น");
  if (reasons.length) return { level: "clearance", reasons, autoApply: false };
  if (yes(4)) reasons.push("มีโรคเรื้อรัง");
  if (i.pregnant) reasons.push("ตั้งครรภ์หรือคลอดภายใน 12 เดือน");
  if (yes(5)) reasons.push("ทานยาประจำ");
  if (reasons.length) return { level: "review", reasons, autoApply: false };
  if (yes(6) || i.injuries.length) return { level: "adjusted", reasons: ["ปรับท่าตามอาการบาดเจ็บ"], autoApply: true };
  return { level: "clear", reasons: [], autoApply: true };
}

// ================================================================ energy & macros
export interface Targets {
  bmi: number; lbm: number | null; bmr: number; bmrMethod: string; tdee: number; kcal: number;
  p: number; c: number; f: number; steps: { label: string; value: string }[]; notes: string[];
}
const r5 = (v: number) => Math.round(v / 5) * 5;
const r10 = (v: number) => Math.round(v / 10) * 10;

export function computeTargets(i: Intake): Targets {
  const h = i.heightCm / 100;
  const bmi = i.weightKg / (h * h);
  const lbm = i.bodyFatPct != null ? i.weightKg * (1 - i.bodyFatPct / 100) : null;
  const steps: Targets["steps"] = [];
  const notes: string[] = [];

  let bmr: number, bmrMethod: string;
  if (i.bia?.bmrKcal) {
    bmr = i.bia.bmrKcal;
    bmrMethod = `จากเครื่อง BIA${i.bia.device ? ` (${i.bia.device})` : ""}`;
  } else if (lbm != null) {
    bmr = 370 + 21.6 * lbm;
    bmrMethod = `Katch-McArdle: 370 + 21.6 × ${lbm.toFixed(1)}`;
  } else {
    bmr = 10 * i.weightKg + 6.25 * i.heightCm - 5 * i.age + (i.sex === "male" ? 5 : -161);
    bmrMethod = "Mifflin-St Jeor";
  }
  const act = ACTIVITY[i.activity];
  const tdee = bmr * act.factor;
  const g = GOALS[i.goal];
  let kcal = tdee * g.kcalFactor;
  const floor = Math.max(bmr, i.sex === "female" ? 1200 : 1500);
  if (kcal < floor) {
    kcal = floor;
    notes.push("ปรับแคลอรีขึ้นให้ไม่ต่ำกว่า BMR เพื่อความปลอดภัย");
  }

  // protein: per kg lean mass when body fat is known; otherwise per kg body weight (adjusted when BMI ≥ 30)
  let p: number, pLabel: string;
  if (lbm != null) {
    p = lbm * g.proteinLbm;
    pLabel = `${g.proteinLbm} g × มวลไร้ไขมัน ${lbm.toFixed(1)} kg`;
  } else {
    const ref = bmi >= 30 ? 25 * h * h : i.weightKg;
    p = ref * g.proteinBw;
    pLabel = `${g.proteinBw} g × ${ref.toFixed(0)} kg${bmi >= 30 ? " (น้ำหนักอ้างอิงที่ BMI 25)" : ""}`;
  }
  const cond = `${i.conditions} ${i.medications} ${(i.conditionTags ?? []).join(" ")}`.toLowerCase();
  if (i.pregnant && kcal < tdee) {
    kcal = tdee;
    notes.push("ตั้งครรภ์/หลังคลอด: ไม่ตั้งเป้าลดแคลอรี ให้แพทย์หรือนักกำหนดอาหารยืนยันก่อน");
  }
  if (/ไต|kidney|ckd/.test(cond)) {
    p = Math.min(p, i.weightKg * 0.8);
    notes.push("มีประวัติโรคไต: จำกัดโปรตีน 0.8 g/kg จนกว่าแพทย์หรือนักกำหนดอาหารจะยืนยัน");
  }
  if (/เบาหวาน|diabet/.test(cond)) notes.push("เบาหวาน: กระจายคาร์บให้เท่ากันทุกมื้อ เน้นข้าวกล้องและผัก ตรวจน้ำตาลตามแพทย์สั่ง");

  let f = (kcal * 0.25) / 9;
  let c = (kcal - p * 4 - f * 9) / 4;
  if (c < 80) {
    f = (kcal * 0.2) / 9;
    c = Math.max(50, (kcal - p * 4 - f * 9) / 4);
  }
  kcal = r10(kcal);
  steps.push(
    { label: "BMI", value: `${bmi.toFixed(1)}` },
    ...(lbm != null ? [{ label: "มวลไร้ไขมัน (LBM)", value: `${lbm.toFixed(1)} kg` }] : []),
    { label: "BMR", value: `${Math.round(bmr).toLocaleString("th-TH")} kcal · ${bmrMethod}` },
    { label: "TDEE", value: `${Math.round(tdee).toLocaleString("th-TH")} kcal · BMR × ${act.factor} (${act.label})` },
    { label: "เป้าแคลอรี", value: `${kcal.toLocaleString("th-TH")} kcal · ${g.label} (×${g.kcalFactor})` },
    { label: "โปรตีน", value: `${r5(p)} g · ${pLabel}` },
    { label: "ไขมัน", value: `${r5(f)} g · ${c < 80 ? "20" : "25"}% ของพลังงาน` },
    { label: "คาร์โบไฮเดรต", value: `${r5(c)} g · พลังงานที่เหลือ` },
  );
  return { bmi, lbm, bmr: Math.round(bmr), bmrMethod, tdee: Math.round(tdee), kcal, p: r5(p), c: r5(c), f: r5(f), steps, notes };
}

// ================================================================ food database (Thai, per base portion)
type Meat = "pork" | "beef" | "chicken" | "fish" | "shellfish";
interface Food {
  name: string; desc: string; slots: MealSlot[]; p: number; c: number; f: number;
  meat?: Meat; allergens: Allergen[]; words: string[];
}
const B: MealSlot[] = ["breakfast"], L: MealSlot[] = ["lunch", "dinner"], S: MealSlot[] = ["snack", "post_workout", "pre_workout"];
export const FOODS: Food[] = [
  { name: "ข้าวต้มอกไก่ + ไข่ต้ม", desc: "ข้าวสวย 150 g, อกไก่ 100 g, ไข่ต้ม 2 ฟอง", slots: B, p: 40, c: 45, f: 11, meat: "chicken", allergens: ["egg"], words: ["ขิง", "ต้นหอม"] },
  { name: "โจ๊กหมูสับ + ไข่ลวก", desc: "โจ๊ก 1 ชาม, หมูสับ 80 g, ไข่ 1 ฟอง", slots: B, p: 28, c: 48, f: 13, meat: "pork", allergens: ["egg", "soy"], words: ["ขิง", "ต้นหอม"] },
  { name: "กรีกโยเกิร์ต กราโนล่า กล้วย", desc: "กรีกโยเกิร์ต 200 g, กราโนล่า 40 g, กล้วย 1 ลูก", slots: B, p: 24, c: 62, f: 9, allergens: ["dairy", "gluten"], words: ["กล้วย"] },
  { name: "ขนมปังโฮลวีต ไข่คน อะโวคาโด", desc: "ขนมปัง 2 แผ่น, ไข่ 3 ฟอง, อะโวคาโด 50 g", slots: B, p: 25, c: 36, f: 22, allergens: ["gluten", "egg"], words: ["อะโวคาโด"] },
  { name: "ข้าวโอ๊ตนมถั่วเหลือง กล้วย เมล็ดเจีย", desc: "ข้าวโอ๊ต 60 g, นมถั่วเหลือง 250 ml, กล้วย 1 ลูก", slots: B, p: 20, c: 70, f: 11, allergens: ["soy", "gluten"], words: ["กล้วย"] },
  { name: "ข้าวกล้อง เต้าหู้ผัดผัก", desc: "ข้าวกล้อง 150 g, เต้าหู้แข็ง 150 g, ผักรวม", slots: [...B, ...L], p: 26, c: 52, f: 14, allergens: ["soy"], words: ["เต้าหู้"] },
  { name: "แซนด์วิชทูน่าโฮลวีต", desc: "ขนมปัง 2 แผ่น, ทูน่าในน้ำแร่ 1 กระป๋อง, ผักสด", slots: [...B, ...S], p: 30, c: 34, f: 8, meat: "fish", allergens: ["fish", "gluten"], words: ["ทูน่า"] },
  { name: "กะเพราไก่ ข้าวกล้อง", desc: "ข้าวกล้อง 150 g, อกไก่ 150 g, ผัดน้ำมันน้อย", slots: L, p: 48, c: 62, f: 12, meat: "chicken", allergens: ["soy"], words: ["กะเพรา", "พริก"] },
  { name: "ข้าวมันไก่ (ไม่เอาหนัง)", desc: "ข้าวมันครึ่งจาน, อกไก่ 150 g, น้ำซุป", slots: L, p: 45, c: 60, f: 14, meat: "chicken", allergens: ["soy"], words: ["ขิง", "แตงกวา"] },
  { name: "สุกี้น้ำทะเล วุ้นเส้น", desc: "กุ้ง ปลาหมึก 150 g, วุ้นเส้น 40 g, ผักรวม, ไข่ 1 ฟอง", slots: L, p: 36, c: 42, f: 8, meat: "shellfish", allergens: ["shellfish", "egg"], words: ["กุ้ง", "ปลาหมึก", "ผักกาด"] },
  { name: "ก๋วยเตี๋ยวต้มยำหมู ไม่ใส่น้ำตาล", desc: "เส้นเล็ก 1 ที่, หมูสับ 100 g, ถั่วลิสงป่น", slots: L, p: 30, c: 50, f: 12, meat: "pork", allergens: ["peanut"], words: ["ถั่วงอก", "ผักชี", "มะนาว"] },
  { name: "สลัดอกไก่ + ขนมปังโฮลวีต", desc: "อกไก่ 150 g, ผักสลัด, น้ำสลัดใส, ขนมปัง 1 แผ่น", slots: L, p: 42, c: 30, f: 14, meat: "chicken", allergens: ["gluten"], words: ["มะเขือเทศ"] },
  { name: "กะเพราหมูสับ ข้าวกล้อง", desc: "ข้าวกล้อง 150 g, หมูสับไม่ติดมัน 150 g", slots: L, p: 36, c: 60, f: 16, meat: "pork", allergens: ["soy"], words: ["กะเพรา", "พริก"] },
  { name: "เนื้อผัดพริกไทยดำ ข้าวกล้อง", desc: "ข้าวกล้อง 150 g, เนื้อวัวสันใน 150 g, หอมใหญ่", slots: L, p: 42, c: 58, f: 15, meat: "beef", allergens: ["soy"], words: ["หอมใหญ่", "พริกไทย"] },
  { name: "แซลมอนย่าง มันหวาน ผักลวก", desc: "แซลมอน 150 g, มันหวาน 200 g, บร็อคโคลี", slots: L, p: 34, c: 48, f: 18, meat: "fish", allergens: ["fish"], words: ["บร็อคโคลี"] },
  { name: "ต้มยำปลากะพง + ข้าวสวย", desc: "ปลากะพง 180 g, ข้าวสวย 150 g, เห็ด", slots: L, p: 38, c: 42, f: 6, meat: "fish", allergens: ["fish"], words: ["เห็ด", "ข่า", "ตะไคร้", "ผักชี"] },
  { name: "ไก่ย่าง ส้มตำไทย ข้าวเหนียว", desc: "อกไก่ย่าง 150 g, ส้มตำไทยไม่ใส่ปู, ข้าวเหนียว 80 g", slots: L, p: 44, c: 55, f: 10, meat: "chicken", allergens: ["peanut", "fish"], words: ["มะละกอ", "ถั่วฝักยาว"] },
  { name: "แกงจืดเต้าหู้หมูสับ ข้าวกล้อง", desc: "หมูสับ 100 g, เต้าหู้ไข่ 1 หลอด, ข้าวกล้อง 150 g", slots: L, p: 30, c: 50, f: 12, meat: "pork", allergens: ["soy", "egg"], words: ["สาหร่าย", "ผักกาด"] },
  { name: "เต้าหู้ทรงเครื่อง ข้าวกล้อง", desc: "เต้าหู้แข็ง 200 g, ผักรวม, ข้าวกล้อง 150 g", slots: L, p: 28, c: 55, f: 16, allergens: ["soy"], words: ["เต้าหู้", "เห็ด"] },
  { name: "กุ้งอบวุ้นเส้น", desc: "กุ้ง 180 g, วุ้นเส้น 50 g, ขิง", slots: L, p: 34, c: 45, f: 9, meat: "shellfish", allergens: ["shellfish", "soy"], words: ["กุ้ง", "ขิง"] },
  { name: "สเต๊กเนื้อ มันฝรั่งอบ สลัด", desc: "เนื้อวัว 180 g, มันฝรั่ง 200 g, สลัด", slots: L, p: 45, c: 40, f: 20, meat: "beef", allergens: [], words: ["มันฝรั่ง"] },
  { name: "ปลานึ่งมะนาว ข้าวสวย", desc: "ปลากะพง 200 g, ข้าวสวย 150 g, ผักลวก", slots: L, p: 38, c: 45, f: 5, meat: "fish", allergens: ["fish"], words: ["มะนาว", "กระเทียม", "ผักชี"] },
  { name: "ถั่วเลนทิลแกงกะหรี่ ข้าวกล้อง", desc: "ถั่วเลนทิล 150 g (สุก), กะทิธัญพืช, ข้าวกล้อง 120 g", slots: L, p: 22, c: 72, f: 12, allergens: [], words: ["ถั่ว", "กะหรี่"] },
  { name: "กรีกโยเกิร์ต + อัลมอนด์", desc: "กรีกโยเกิร์ต 150 g, อัลมอนด์ 15 เม็ด", slots: S, p: 18, c: 12, f: 13, allergens: ["dairy", "treenut"], words: ["อัลมอนด์"] },
  { name: "เวย์โปรตีน + กล้วย", desc: "เวย์ 1 สกู๊ป, กล้วยหอม 1 ลูก", slots: S, p: 26, c: 30, f: 2, allergens: ["dairy"], words: ["กล้วย"] },
  { name: "ไข่ต้ม + มันหวานนึ่ง", desc: "ไข่ต้ม 2 ฟอง, มันหวาน 150 g", slots: S, p: 13, c: 30, f: 10, allergens: ["egg"], words: ["มันหวาน"] },
  { name: "นมถั่วเหลืองไม่หวาน + ถั่วแระ", desc: "นมถั่วเหลือง 250 ml, ถั่วแระ 100 g", slots: S, p: 20, c: 14, f: 9, allergens: ["soy"], words: ["ถั่วแระ"] },
  { name: "ผลไม้รวม + ถั่วลิสงอบ", desc: "ผลไม้ 1 ถ้วย, ถั่วลิสงอบ 20 g", slots: S, p: 7, c: 30, f: 10, allergens: ["peanut"], words: ["ถั่วลิสง"] },
  { name: "อกไก่นึ่ง + แอปเปิล", desc: "อกไก่ 100 g, แอปเปิล 1 ลูก", slots: S, p: 31, c: 22, f: 3, meat: "chicken", allergens: [], words: ["แอปเปิล"] },
  { name: "สมูทตี้กล้วย นมอัลมอนด์ โปรตีนถั่วลันเตา", desc: "กล้วย 1 ลูก, นมอัลมอนด์ 250 ml, โปรตีนถั่วลันเตา 1 สกู๊ป", slots: [...B, ...S], p: 26, c: 34, f: 6, allergens: ["treenut"], words: ["กล้วย", "อัลมอนด์"] },
  { name: "ข้าวกล้อง ฟักทองนึ่ง ผัดถั่วลันเตา", desc: "ข้าวกล้อง 150 g, ฟักทอง 150 g, ถั่วลันเตา 100 g", slots: [...B, ...L], p: 14, c: 75, f: 6, allergens: [], words: ["ฟักทอง", "ถั่วลันเตา"] },
  { name: "โปรตีนถั่วลันเตา + ข้าวโพดต้ม", desc: "โปรตีนถั่วลันเตา 1 สกู๊ป, ข้าวโพด 1 ฝัก", slots: S, p: 24, c: 30, f: 4, allergens: [], words: ["ข้าวโพด"] },
];

const SLOT_PLAN: Record<3 | 4 | 5, [MealSlot, number][]> = {
  3: [["breakfast", 0.3], ["lunch", 0.35], ["dinner", 0.35]],
  4: [["breakfast", 0.25], ["lunch", 0.3], ["snack", 0.15], ["dinner", 0.3]],
  5: [["breakfast", 0.22], ["snack", 0.1], ["lunch", 0.26], ["post_workout", 0.14], ["dinner", 0.28]],
};

const words = (s: string | undefined) => (s ?? "").split(/[,，、\s]+/).map((w) => w.trim()).filter((w) => w.length >= 2);
const mentions = (food: Food, w: string) => food.name.includes(w) || food.desc.includes(w) || food.words.some((x) => x.includes(w) || w.includes(x));

export function allowedFood(food: Food, i: Pick<Intake, "diet" | "allergies" | "dislikes"> & { allergyOther?: string }): string | null {
  const bad = food.allergens.find((a) => i.allergies.includes(a));
  if (bad) return `แพ้${ALLERGENS[bad]}`;
  const other = words(i.allergyOther).find((w) => mentions(food, w));
  if (other) return `แพ้${other}`;
  const m = food.meat;
  const veg = !m;
  if (i.diet === "vegan" && (!veg || food.allergens.some((a) => a === "dairy" || a === "egg"))) return "วีแกน";
  if (i.diet === "vegetarian" && !veg) return "มังสวิรัติ";
  if (i.diet === "pescatarian" && m && m !== "fish" && m !== "shellfish") return "ทานเฉพาะปลา/อาหารทะเล";
  if (i.diet === "no_pork" && m === "pork") return "ไม่ทานหมู";
  if (i.diet === "no_beef" && m === "beef") return "ไม่ทานเนื้อวัว";
  const hit = words(i.dislikes).find((w) => mentions(food, w));
  if (hit) return `ไม่ทาน${hit}`;
  return null;
}

/** Scale "150 g" / "250 ml" amounts in a portion description */
function scaleDesc(desc: string, k: number) {
  if (Math.abs(k - 1) < 0.01) return desc;
  return desc.replace(/(\d+)\s?(g|ml)/g, (_, n, u) => `${Math.round((Number(n) * k) / 10) * 10} ${u}`);
}

const ADD_ONS: { name: string; desc: string; p: number; c: number; f: number; allergens: Allergen[]; words: string[]; meat?: Meat }[] = [
  { name: "ข้าวกล้อง 100 g", desc: "", p: 3, c: 23, f: 1, allergens: [], words: [] },
  { name: "กล้วยหอม 1 ลูก", desc: "", p: 1, c: 27, f: 0, allergens: [], words: ["กล้วย"] },
  { name: "มันหวานนึ่ง 150 g", desc: "", p: 2, c: 30, f: 0, allergens: [], words: ["มันหวาน"] },
  { name: "อะโวคาโดครึ่งลูก", desc: "", p: 2, c: 6, f: 15, allergens: [], words: ["อะโวคาโด"] },
  { name: "น้ำมันมะกอก 1 ช้อนโต๊ะ (ราดสลัด/ผัด)", desc: "", p: 0, c: 0, f: 14, allergens: [], words: [] },
];
function mealAt(food: Food, slot: MealSlot, portion: number): GenMeal {
  const base = kcalFrom(food.p, food.c, food.f);
  return {
    slot, name: food.name, desc: scaleDesc(food.desc, portion), portion,
    p: Math.round(food.p * portion), c: Math.round(food.c * portion), f: Math.round(food.f * portion), kcal: Math.round(base * portion),
  };
}

export interface GenMeal { slot: MealSlot; name: string; desc: string; kcal: number; p: number; c: number; f: number; portion: number }
export interface GenMealPlan { days: { date: string; meals: GenMeal[] }[]; excluded: { name: string; reason: string }[]; warnings: string[] }

export function generateMealPlan(i: Intake, t: Targets, start: string, days = 7): GenMealPlan {
  const ok = FOODS.filter((f) => !allowedFood(f, i));
  const excluded = FOODS.filter((f) => allowedFood(f, i)).map((f) => ({ name: f.name, reason: allowedFood(f, i)! }));
  const warnings: string[] = [];
  if (i.allergies.includes("fish") || i.allergies.includes("shellfish"))
    warnings.push("อาหารไทยหลายเมนูใช้น้ำปลาหรือซอสหอยนางรม แจ้งร้านทุกครั้งว่าแพ้อาหารทะเล");
  if (i.allergies.includes("peanut")) warnings.push("ระวังถั่วลิสงในส้มตำ ก๋วยเตี๋ยว และน้ำจิ้ม");
  const plan = SLOT_PLAN[i.mealsPerDay];
  const out: GenMealPlan["days"] = [];
  for (let d = 0; d < days; d++) {
    const date = addDays(start, d);
    const used = new Set<string>();
    const meals: GenMeal[] = [];
    plan.forEach(([slot, share], si) => {
      const inSlot = ok.filter((f) => f.slots.includes(slot));
      if (!inSlot.length) {
        if (d === 0) warnings.push(`ไม่มีเมนูในฐานข้อมูลที่ตรงเงื่อนไขสำหรับ${slot === "breakfast" ? "มื้อเช้า" : slot === "snack" || slot === "post_workout" ? "ของว่าง" : "มื้อหลัก"} โค้ชต้องเพิ่มเมนูเอง`);
        return;
      }
      const fresh = inSlot.filter((f) => !used.has(f.name));
      const cands = fresh.length ? fresh : inSlot;
      const food = cands[(d * 3 + si * 5) % cands.length];
      used.add(food.name);
      const base = kcalFrom(food.p, food.c, food.f);
      const portion = Math.min(2, Math.max(0.5, Math.round(((t.kcal * share) / base) * 4) / 4));
      meals.push(mealAt(food, slot, portion));
    });
    const total = () => meals.reduce((a, m) => ({ kcal: a.kcal + m.kcal, p: a.p + m.p, c: a.c + m.c, f: a.f + m.f }), { kcal: 0, p: 0, c: 0, f: 0 });

    // 1) protein far above target (protein-dense dishes): trim the most protein-dense portions
    for (let n = 0; n < 16 && total().p > t.p * 1.15; n++) {
      const idx = meals.map((m, k) => [k, m.p / Math.max(1, m.kcal), m.portion] as const).filter(([, , pr]) => pr > 0.5).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (idx === undefined) break;
      const m = meals[idx];
      const food = FOODS.find((f) => f.name === m.name)!;
      meals[idx] = mealAt(food, m.slot, m.portion - 0.25);
    }
    // 1b) carbs well above target while energy is already met: trim the most carb-dense portion
    for (let n = 0; n < 6 && total().c > t.c * 1.1 && total().kcal > t.kcal * 0.95; n++) {
      const idx = meals.map((m, k) => [k, m.c / Math.max(1, m.kcal), m.portion] as const).filter(([, , pr]) => pr > 0.75).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (idx === undefined) break;
      const m = meals[idx];
      const food = FOODS.find((f) => f.name === m.name);
      if (!food) break;
      meals[idx] = mealAt(food, m.slot, m.portion - 0.25);
    }
    // 1c) fat well above target: trim the most fat-dense portion (the energy is refilled with carbs below)
    for (let n = 0; n < 6 && total().f > t.f * 1.15; n++) {
      const idx = meals.map((m, k) => [k, (m.f * 9) / Math.max(1, m.kcal), m.portion] as const).filter(([, , pr]) => pr > 0.75).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (idx === undefined) break;
      const m = meals[idx];
      const food = FOODS.find((f) => f.name === m.name);
      if (!food) break;
      meals[idx] = mealAt(food, m.slot, m.portion - 0.25);
    }
    // 2) fill the remaining energy with carbs first, then fat, from add-ons that fit the restrictions
    const addOns = ADD_ONS.filter((a) => !allowedFood({ ...a, slots: L }, i));
    const portionOf = (name: string) => meals.find((m) => m.name === `เพิ่ม: ${name}`)?.portion ?? 0;
    for (let n = 0; n < 12; n++) {
      const tt = total();
      if (t.kcal - tt.kcal < 120) break;
      const wantFat = tt.f < t.f * 0.85 && tt.c >= t.c * 0.9;
      // spread add-ons (rice, banana, sweet potato…) — at most 2 portions each
      const a = addOns
        .filter((x) => (wantFat ? x.f > 5 : x.c > 15) && portionOf(x.name) < 2)
        .sort((x, y) => portionOf(x.name) - portionOf(y.name))[0] ?? addOns.find((x) => portionOf(x.name) < 2);
      if (!a) break;
      const host = meals.filter((m) => m.slot === "lunch" || m.slot === "dinner").sort((x, y) => x.kcal - y.kcal)[0] ?? meals[0];
      const existing = meals.findIndex((m) => m.name === `เพิ่ม: ${a.name}`);
      const k = existing >= 0 ? meals[existing].portion + 1 : 1;
      const row: GenMeal = { slot: existing >= 0 ? meals[existing].slot : host?.slot ?? "lunch", name: `เพิ่ม: ${a.name}`, desc: k > 1 ? `${k} ส่วน` : "", p: Math.round(a.p * k), c: Math.round(a.c * k), f: Math.round(a.f * k), kcal: Math.round(kcalFrom(a.p, a.c, a.f) * k), portion: k };
      if (existing >= 0) meals[existing] = row;
      else meals.push(row);
    }
    // 3) protein still short: add one protein booster
    if (meals.length && total().p < t.p * 0.9) {
      const boosters: GenMeal[] = (
        [
          ["เวย์โปรตีน 1 สกู๊ป", "ผสมน้ำเปล่า", 24, 3, 1.5, ["dairy"], undefined],
          ["อกไก่นึ่ง 100 g", "", 31, 0, 3.6, [], "chicken"],
          ["เต้าหู้แข็ง 150 g", "นึ่งหรืออบ", 18, 3, 9, ["soy"], undefined],
          ["ไข่ขาว 5 ฟอง", "ต้มหรือตุ๋น", 18, 1, 0, ["egg"], undefined],
          ["โปรตีนถั่วลันเตา 1 สกู๊ป", "ผสมน้ำ", 24, 2, 2, [], undefined],
        ] as [string, string, number, number, number, Allergen[], Meat | undefined][]
      )
        .filter(([name, desc, p, c, f, allergens, meat]) => !allowedFood({ name, desc, p, c, f, allergens, meat, slots: S, words: [] }, i))
        .map(([name, desc, p, c, f]) => ({ slot: "snack" as MealSlot, name, desc, p, c, f, kcal: kcalFrom(p, c, f), portion: 1 }))
        // leanest first, so boosting protein doesn't push fat over the target
        .sort((a, b) => b.p / b.kcal - a.p / a.kcal);
      // up to 3 boosters (plant-based plans often need more than one), each at most 2 servings
      for (let n = 0; n < 4 && boosters.length && total().p < t.p * 0.9; n++) {
        const b = boosters[n % boosters.length];
        const name = `เสริมโปรตีน: ${b.name}`;
        const at = meals.findIndex((m) => m.name === name);
        if (at >= 0 && meals[at].portion >= 2) continue;
        const k = at >= 0 ? meals[at].portion + 1 : 1;
        const row = { ...b, name, desc: k > 1 ? `${k} ส่วน${b.desc ? ` · ${b.desc}` : ""}` : b.desc, p: b.p * k, c: b.c * k, f: b.f * k, kcal: b.kcal * k, portion: k };
        if (at >= 0) meals[at] = row;
        else meals.push(row);
      }
    }
    // 4) energy over target (booster or portion rounding on small targets): drop add-ons, then trim carb-dense portions
    for (let n = 0; n < 8 && total().kcal > t.kcal * 1.06; n++) {
      const addIdx = meals.findIndex((m) => m.name.startsWith("เพิ่ม: "));
      if (addIdx >= 0) {
        meals.splice(addIdx, 1);
        continue;
      }
      const idx = meals
        .map((m, k) => [k, m.c / Math.max(1, m.kcal), m.portion, FOODS.some((f) => f.name === m.name)] as const)
        .filter(([, , pr, isFood]) => isFood && pr > 0.5)
        .sort((a, b) => b[1] - a[1])[0]?.[0];
      if (idx === undefined) break;
      const m = meals[idx];
      meals[idx] = mealAt(FOODS.find((f) => f.name === m.name)!, m.slot, m.portion - 0.25);
    }
    out.push({ date, meals });
  }
  return { days: out, excluded, warnings };
}

// ================================================================ training program
type Pattern = "squat" | "hinge" | "lunge" | "hpush" | "vpush" | "hpull" | "vpull" | "core" | "legcurl" | "calf" | "lateral" | "biceps" | "triceps" | "rearDelt" | "cardio";
interface Option { name: string; eq: Equipment[]; avoid: InjuryArea[]; cue?: string; hard?: boolean }
const ALL: Equipment[] = ["gym", "home", "bodyweight"];
const LIB: Record<Pattern, Option[]> = {
  squat: [
    { name: "Back Squat", eq: ["gym"], avoid: ["knee", "lowback", "shoulder"] },
    { name: "Goblet Squat", eq: ["gym", "home"], avoid: ["knee"] },
    { name: "Bodyweight Squat", eq: ["bodyweight"], avoid: ["knee"] },
    { name: "Leg Press (จำกัดองศา 90°)", eq: ["gym"], avoid: [], cue: "ลงแค่เข่างอ 90° ไม่ล็อกเข่าด้านบน" },
    { name: "Box Squat (นั่งถึงกล่องระดับเข่า)", eq: ALL, avoid: [], cue: "แตะกล่องเบา ๆ แล้วลุก หน้าแข้งตั้งตรง" },
  ],
  hinge: [
    { name: "Romanian Deadlift", eq: ["gym"], avoid: ["lowback"] },
    { name: "Dumbbell RDL", eq: ["home"], avoid: ["lowback"] },
    { name: "Hip Thrust", eq: ["gym"], avoid: [], cue: "ล็อกสะโพกด้านบน ไม่แอ่นหลัง" },
    { name: "Glute Bridge", eq: ALL, avoid: [], cue: "เกร็งก้นค้าง 2 วิ ด้านบน" },
  ],
  lunge: [
    { name: "Bulgarian Split Squat", eq: ["gym", "home"], avoid: ["knee", "ankle", "hip"] },
    { name: "Reverse Lunge", eq: ALL, avoid: ["knee", "ankle"] },
    { name: "Single-leg Glute Bridge", eq: ALL, avoid: [] },
  ],
  hpush: [
    { name: "Bench Press", eq: ["gym"], avoid: ["shoulder", "wrist"] },
    { name: "Dumbbell Bench Press", eq: ["gym", "home"], avoid: ["shoulder"] },
    { name: "Push-up", eq: ["bodyweight"], avoid: ["wrist", "shoulder"] },
    { name: "Dumbbell Floor Press (จับแบบหันฝ่ามือเข้าหากัน)", eq: ["gym", "home"], avoid: [], cue: "ศอกทำมุม 45° กับลำตัว" },
    { name: "Incline Push-up บนโต๊ะ (กำดัมเบล/กำปั้น)", eq: ["bodyweight"], avoid: [], cue: "ข้อมือตรง ไม่หักข้อมือ" },
  ],
  vpush: [
    { name: "Overhead Press", eq: ["gym"], avoid: ["shoulder", "lowback", "neck"] },
    { name: "Seated Dumbbell Press", eq: ["gym", "home"], avoid: ["shoulder", "neck"] },
    { name: "Pike Push-up", eq: ["bodyweight"], avoid: ["shoulder", "wrist", "neck"], hard: true },
    { name: "Landmine Press", eq: ["gym"], avoid: ["wrist"], cue: "ดันเฉียงขึ้น ไม่ยกเหนือศีรษะตรง ๆ" },
    { name: "Scaption ยางยืด (ยกไม่เกินระดับไหล่)", eq: ["home", "bodyweight", "gym"], avoid: [] },
  ],
  hpull: [
    { name: "Barbell Row", eq: ["gym"], avoid: ["lowback"] },
    { name: "One-arm Dumbbell Row (มือพยุงม้านั่ง)", eq: ["home"], avoid: [] },
    { name: "Band Row", eq: ["bodyweight"], avoid: [] },
    { name: "Chest-supported Row", eq: ["gym"], avoid: [], cue: "อกแนบเบาะ หลังไม่รับแรง" },
  ],
  vpull: [
    { name: "Pull-up", eq: ["gym"], avoid: ["shoulder", "wrist"], hard: true },
    { name: "Lat Pulldown (จับกว้างเท่าไหล่)", eq: ["gym"], avoid: [] },
    { name: "Band Pulldown", eq: ["home", "bodyweight"], avoid: [] },
  ],
  core: [
    { name: "Hanging Leg Raise", eq: ["gym"], avoid: ["lowback", "shoulder", "wrist"], hard: true },
    { name: "Plank", eq: ["home", "bodyweight"], avoid: ["wrist", "shoulder"] },
    { name: "Dead Bug", eq: ALL, avoid: [], cue: "หลังล่างแนบพื้นตลอด" },
  ],
  legcurl: [
    { name: "Lying Leg Curl", eq: ["gym"], avoid: [] },
    { name: "Swiss Ball / Towel Leg Curl", eq: ["home", "bodyweight"], avoid: ["knee"] },
    { name: "Glute Bridge Hold", eq: ALL, avoid: [] },
  ],
  calf: [
    { name: "Standing Calf Raise", eq: ALL, avoid: ["ankle"] },
    { name: "Seated Calf Raise", eq: ["gym", "home"], avoid: [] },
    { name: "Tibialis Raise พิงผนัง", eq: ALL, avoid: [] },
  ],
  lateral: [
    { name: "Dumbbell Lateral Raise", eq: ["gym", "home"], avoid: ["shoulder"] },
    { name: "Cable Lateral Raise (ไม่เกินระดับไหล่)", eq: ["gym"], avoid: [] },
    { name: "Band Lateral Raise (ไม่เกินระดับไหล่)", eq: ["home", "bodyweight"], avoid: [] },
  ],
  biceps: [
    { name: "Barbell Curl", eq: ["gym"], avoid: ["wrist"] },
    { name: "Hammer Curl", eq: ["gym", "home"], avoid: [] },
    { name: "Band Curl", eq: ["bodyweight"], avoid: [] },
  ],
  triceps: [
    { name: "Skull Crusher", eq: ["gym", "home"], avoid: ["wrist", "shoulder"] },
    { name: "Triceps Pushdown (เชือก)", eq: ["gym"], avoid: [] },
    { name: "Band Triceps Extension", eq: ["home", "bodyweight"], avoid: [] },
  ],
  rearDelt: [
    { name: "Face Pull", eq: ["gym"], avoid: [] },
    { name: "Band Pull-apart", eq: ["home", "bodyweight"], avoid: [] },
  ],
  cardio: [
    { name: "Jump Rope", eq: ["home", "bodyweight"], avoid: ["knee", "ankle"] },
    { name: "Incline Walk บนลู่วิ่ง", eq: ["gym"], avoid: [] },
    { name: "Stationary Bike", eq: ["gym"], avoid: [] },
    { name: "เดินเร็ว", eq: ["home", "bodyweight"], avoid: [] },
  ],
};

const DAY_PATTERNS: Record<string, { title: string; p: Pattern[] }> = {
  fbA: { title: "Full Body A", p: ["squat", "hpush", "hpull", "hinge", "core", "calf"] },
  fbB: { title: "Full Body B", p: ["hinge", "vpush", "vpull", "lunge", "core", "rearDelt"] },
  fbC: { title: "Full Body C", p: ["lunge", "hpush", "vpull", "hinge", "core", "lateral"] },
  upper: { title: "Upper", p: ["hpush", "hpull", "vpush", "vpull", "lateral", "biceps", "triceps"] },
  lower: { title: "Lower", p: ["squat", "hinge", "lunge", "legcurl", "calf", "core"] },
  push: { title: "Push", p: ["hpush", "vpush", "lateral", "triceps", "core"] },
  pull: { title: "Pull", p: ["vpull", "hpull", "rearDelt", "biceps", "core"] },
  legs: { title: "Legs", p: ["squat", "hinge", "lunge", "legcurl", "calf"] },
};
// weekday offsets (0 = start day) for each training frequency
const SPLITS: Record<number, [number, string][]> = {
  2: [[0, "fbA"], [3, "fbB"]],
  3: [[0, "fbA"], [2, "fbB"], [4, "fbC"]],
  4: [[0, "upper"], [1, "lower"], [3, "upper"], [4, "lower"]],
  5: [[0, "upper"], [1, "lower"], [3, "push"], [4, "pull"], [5, "legs"]],
  6: [[0, "push"], [1, "pull"], [2, "legs"], [3, "push"], [4, "pull"], [5, "legs"]],
};

export interface GenExercise { name: string; sets: number; reps: string; rest: number; notes: string }
export interface GenProgram {
  title: string;
  days: { date: string; title: string; rest: boolean; notes: string; exercises: GenExercise[] }[];
  substitutions: { from: string; to: string; area: InjuryArea }[];
  rules: string[];
}

export function generateProgram(i: Intake, start: string): GenProgram {
  const sc = screen(i);
  const careful = sc.level === "clearance" || sc.level === "review";
  const injured = new Set(i.injuries.map((x) => x.area));
  const subs: GenProgram["substitutions"] = [];
  const perDay = i.sessionMin === 45 ? 4 : i.sessionMin === 60 ? 5 : 6;
  const freq = Math.min(6, Math.max(2, careful ? Math.min(i.daysPerWeek, 3) : i.daysPerWeek));
  const rules: string[] = [];

  const pick = (pat: Pattern) => {
    const novice = careful || i.experience === "beginner";
    const fits = LIB[pat].filter((o) => o.eq.includes(i.equipment) && !(novice && o.hard));
    const first = fits[0];
    const chosen = fits.find((o) => !o.avoid.some((a) => injured.has(a))) ?? fits[fits.length - 1];
    if (first && chosen && first !== chosen) {
      const area = first.avoid.find((a) => injured.has(a))!;
      if (!subs.some((s) => s.from === first.name)) subs.push({ from: first.name, to: chosen.name, area });
    }
    return chosen;
  };

  // volume & intensity from goal × experience, capped when PAR-Q needs care
  const main =
    careful ? { sets: 2, reps: "10-12", rpe: "RPE 5–6" }
    : i.experience === "beginner" ? { sets: 3, reps: i.goal === "health" ? "10-12" : "8-10", rpe: "RPE 7" }
    : i.experience === "intermediate" ? { sets: i.goal === "health" ? 3 : 4, reps: i.goal === "muscle_gain" ? "6-10" : "6-8", rpe: "RPE 7–8" }
    : { sets: 4, reps: i.goal === "muscle_gain" ? "6-10" : "5-7", rpe: "RPE 8" };
  const acc = careful ? { sets: 2, reps: "12-15" } : i.experience === "beginner" ? { sets: 2, reps: "12" } : { sets: 3, reps: "10-12" };

  if (careful) rules.push("ความหนักต่ำ (RPE 5–6) ไม่เกิน 3 วัน/สัปดาห์ จนกว่าโค้ชอนุมัติ", "หยุดทันทีถ้าเจ็บหน้าอก เวียนหัว หรือหายใจไม่ทัน");
  else rules.push(`ท่าหลัก ${main.sets}×${main.reps} ${main.rpe} · ท่าเสริม ${acc.sets}×${acc.reps}`);
  if (i.parq[0]) rules.push("ความดันสูง: ห้ามกลั้นหายใจขณะออกแรง หายใจออกตอนดัน/ยก และเลี่ยงท่าที่ศีรษะต่ำกว่าหัวใจ");
  if (injured.size) rules.push(`เลี่ยงท่าที่กด${[...injured].map((a) => INJURY_AREAS[a]).join(", ")} และเริ่มเบา ปวดได้ไม่เกิน 2 จาก 10`);
  if (i.goal === "fat_loss" && !careful) rules.push("ปิดท้ายด้วยคาร์ดิโอเบา 15 นาทีทุกวันฝึก");

  const map = new Map(SPLITS[freq].map(([d, k]) => [d, k]));
  const days: GenProgram["days"] = [];
  for (let d = 0; d < 7; d++) {
    const date = addDays(start, d);
    const key = map.get(d);
    if (!key) {
      days.push({ date, title: "Rest day", rest: true, notes: careful ? "เดินเบา ๆ 20–30 นาที" : "เดิน 6,000–8,000 ก้าว ยืดเหยียด 10 นาที", exercises: [] });
      continue;
    }
    const tpl = DAY_PATTERNS[key];
    const exercises: GenExercise[] = tpl.p.slice(0, perDay).map((pat, idx) => {
      const o = pick(pat);
      const isMain = idx < 2 && ["squat", "hinge", "hpush", "vpush", "hpull", "vpull", "lunge"].includes(pat);
      const touchesInjury = LIB[pat][0].avoid.some((a) => injured.has(a));
      const notes = [o.cue, touchesInjury ? "เริ่มเบา ถ้าปวดเกิน 2/10 ให้หยุดท่านี้" : "", isMain && !careful ? `เลือกน้ำหนักที่เหลือแรงอีก 2–3 ครั้ง (${main.rpe})` : ""].filter(Boolean).join(" · ");
      return isMain
        ? { name: o.name, sets: main.sets, reps: main.reps, rest: careful ? 120 : 120, notes }
        : { name: o.name, sets: acc.sets, reps: pat === "core" ? (o.name.includes("Plank") ? "30-45 วิ" : o.name.includes("Dead Bug") ? "8/ข้าง" : "10-12") : acc.reps, rest: 75, notes };
    });
    if (i.goal === "fat_loss" && !careful) {
      const c = pick("cardio");
      exercises.push({ name: c.name, sets: 1, reps: "15 นาที", rest: 0, notes: "หายใจทางจมูกได้ พูดเป็นประโยคได้" });
    }
    days.push({ date, title: tpl.title, rest: false, notes: careful ? "วอร์มอัพ 10 นาที วัดชีพจรก่อนและหลังฝึก" : "วอร์มอัพ 8–10 นาที", exercises });
  }
  const goalLabel = GOALS[i.goal].label;
  return { title: `${goalLabel} ${freq} วัน/สัปดาห์ (สร้างอัตโนมัติ)`, days, substitutions: subs, rules };
}

/** Default activity level from training days, used when the client hasn't chosen one */
export const activityFromDays = (days: number): Activity => (days <= 1 ? "sedentary" : days <= 3 ? "light" : days <= 5 ? "moderate" : "active");
