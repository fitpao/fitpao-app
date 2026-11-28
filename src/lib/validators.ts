import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "รูปแบบวันที่ไม่ถูกต้อง");
/** a number field that may be left blank, within a sane range */
const optionalIn = (min: number, max: number, label: string) =>
  z.union([z.number().min(min, `${label} ${min}–${max}`).max(max, `${label} ${min}–${max}`), z.literal(""), z.null()]).optional();

export const exerciseSchema = z.object({
  name: z.string().trim().min(1, "กรุณาใส่ชื่อท่า").max(120, "ชื่อท่ายาวเกิน 120 ตัวอักษร"),
  sets: z.number().int().min(1, "เซ็ตอย่างน้อย 1").max(20),
  reps: z.string().trim().min(1, "กรุณาใส่จำนวนครั้ง เช่น 8-10").max(30, "จำนวนครั้งยาวเกินไป"),
  weight_kg: optionalIn(0, 1000, "น้ำหนัก"),
  rest_seconds: optionalIn(0, 3600, "เวลาพัก (วินาที)"),
  tempo: z.string().max(30, "Tempo ยาวเกินไป").optional(),
  notes: z.string().max(500, "หมายเหตุท่ายาวเกิน 500 ตัวอักษร").optional(),
});

export const programPayloadSchema = z
  .object({
    client_id: z.uuid(),
    title: z.string().trim().min(1, "กรุณาตั้งชื่อโปรแกรม").max(120, "ชื่อโปรแกรมยาวเกิน 120 ตัวอักษร"),
    period: z.enum(["daily", "weekly", "monthly"]),
    start_date: isoDate,
    end_date: isoDate,
    notes: z.string().max(2000, "หมายเหตุยาวเกิน 2,000 ตัวอักษร").optional(),
    days: z
      .array(
        z.object({
          date: isoDate,
          title: z.string().max(120, "ชื่อวันยาวเกิน 120 ตัวอักษร"),
          notes: z.string().max(1000, "หมายเหตุวันยาวเกิน 1,000 ตัวอักษร").optional(),
          is_rest_day: z.boolean(),
          exercises: z.array(exerciseSchema).max(30, "วันละไม่เกิน 30 ท่า"),
        }),
      )
      .min(1)
      .max(31),
  })
  .refine((p) => p.days.some((d) => !d.is_rest_day && d.exercises.length > 0), {
    message: "ต้องมีอย่างน้อย 1 วันที่มีท่าฝึก",
  })
  .refine((p) => p.end_date >= p.start_date && p.days.every((d) => d.date >= p.start_date && d.date <= p.end_date), {
    message: "วันฝึกต้องอยู่ในช่วงวันที่ของโปรแกรม",
  });
export type ProgramPayload = z.infer<typeof programPayloadSchema>;

export const mealSchema = z.object({
  slot: z.enum(["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"]),
  name: z.string().trim().min(1, "กรุณาใส่ชื่อเมนู").max(120, "ชื่อเมนูยาวเกิน 120 ตัวอักษร"),
  description: z.string().max(500, "รายละเอียดเมนูยาวเกิน 500 ตัวอักษร").optional(),
  calories: optionalIn(0, 10000, "แคลอรี"),
  protein_g: optionalIn(0, 1000, "โปรตีน"),
  carbs_g: optionalIn(0, 1000, "คาร์บ"),
  fat_g: optionalIn(0, 1000, "ไขมัน"),
});

export const mealPlanPayloadSchema = z
  .object({
    client_id: z.uuid(),
    title: z.string().trim().min(1, "กรุณาตั้งชื่อแผนอาหาร").max(120, "ชื่อแผนยาวเกิน 120 ตัวอักษร"),
    period: z.enum(["daily", "weekly"]),
    start_date: isoDate,
    end_date: isoDate,
    target_calories: optionalIn(0, 10000, "แคลอรีเป้าหมาย"),
    target_protein_g: optionalIn(0, 1000, "โปรตีนเป้าหมาย"),
    target_carbs_g: optionalIn(0, 1000, "คาร์บเป้าหมาย"),
    target_fat_g: optionalIn(0, 1000, "ไขมันเป้าหมาย"),
    notes: z.string().max(2000, "หมายเหตุยาวเกิน 2,000 ตัวอักษร").optional(),
    days: z.array(z.object({ date: isoDate, meals: z.array(mealSchema).max(12, "วันละไม่เกิน 12 มื้อ") })).min(1).max(7),
  })
  .refine((p) => p.days.some((d) => d.meals.length > 0), { message: "ต้องมีอย่างน้อย 1 มื้อ" });
export type MealPlanPayload = z.infer<typeof mealPlanPayloadSchema>;

export const setLogSchema = z.object({
  workout_exercise_id: z.uuid(),
  set_number: z.number().int().min(1).max(30),
  reps: z.number().int().min(0).max(1000).nullable(),
  weight_kg: z.number().min(0).max(1000).nullable(),
  rpe: z.number().min(1).max(10).nullable(),
});

// ---------- Phase A: body metrics, monthly reports, trainer money ----------
const opt = (min: number, max: number, label: string) =>
  z.number().min(min, `${label}ต้องอยู่ระหว่าง ${min}–${max}`).max(max, `${label}ต้องอยู่ระหว่าง ${min}–${max}`).nullable();

export const bodyLogSchema = z.object({
  log_date: isoDate,
  weight_kg: z.number({ error: "กรอกน้ำหนัก" }).min(25, "น้ำหนักต้องอยู่ระหว่าง 25–300 kg").max(300, "น้ำหนักต้องอยู่ระหว่าง 25–300 kg"),
  body_fat_pct: opt(2, 70, "ไขมัน "),
  muscle_kg: opt(5, 100, "มวลกล้ามเนื้อ "),
  waist_cm: opt(10, 250, "รอบเอว "),
  hip_cm: opt(10, 250, "รอบสะโพก "),
  chest_cm: opt(10, 250, "รอบอก "),
  arm_cm: opt(10, 250, "รอบแขน "),
  thigh_cm: opt(10, 250, "รอบต้นขา "),
  note: z.string().trim().max(1000, "หมายเหตุยาวเกินไป").nullable(),
  photo_path: z.string().max(300).nullable(),
});
export type BodyLogInput = z.infer<typeof bodyLogSchema>;

export const reportSendSchema = z
  .object({
    client_id: z.uuid(),
    note: z.string().trim().max(1500, "ข้อความยาวเกิน 1,500 ตัวอักษร"),
    next_goals: z.array(z.string().trim().min(1).max(120, "เป้าหมายแต่ละข้อไม่เกิน 120 ตัวอักษร")).max(5, "เป้าหมายไม่เกิน 5 ข้อ"),
    renew_invite: z.boolean(),
  })
  .refine((r) => r.note.length > 0 || r.next_goals.length > 0, { message: "เขียนข้อความถึงลูกค้า หรือเป้าหมายเดือนหน้าอย่างน้อย 1 ข้อ" });
export type ReportSendInput = z.infer<typeof reportSendSchema>;

export const BANK_CODES = ["kbank", "scb", "bbl", "ktb", "bay", "ttb", "gsb", "uob"] as const;
export const bankAccountSchema = z.object({
  bank_code: z.enum(BANK_CODES, { error: "เลือกธนาคาร" }),
  account_number: z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{10,12}$/, "เลขบัญชีต้องเป็นตัวเลข 10–12 หลัก")),
  holder_name: z.string().trim().min(2, "ใส่ชื่อบัญชีตามหน้าสมุด").max(80, "ชื่อบัญชียาวเกินไป"),
  confirm: z.literal("on", { error: "ยืนยันว่าเป็นบัญชีของคุณเอง" }),
});

/** baht as typed ("1,500.50") → satang */
export const payoutAmountSchema = z
  .string()
  .transform((v) => v.replace(/,/g, "").trim())
  .pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, "ใส่จำนวนเงินเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง"))
  .transform((v) => Math.round(Number(v) * 100))
  .pipe(z.number().min(30000, "ถอนขั้นต่ำ 300 บาท").max(100_000_000, "จำนวนเงินมากเกินไป"));

// ---------- Phase B1: health screening + goals ----------
const INJURY_AREAS = ["lowback", "knee", "shoulder", "wrist", "neck", "hip", "ankle"] as const;
const ALLERGENS = ["shellfish", "fish", "dairy", "egg", "peanut", "treenut", "soy", "gluten"] as const;
const text = (max: number) => z.string().trim().max(max, `ยาวเกิน ${max} ตัวอักษร`);

export const intakeHealthSchema = z
  .object({
    parq: z.array(z.boolean()).length(7),
    condition_tags: z.array(text(60)).max(20),
    conditions: text(1000),
    medications: text(1000),
    surgeries: text(1000),
    pregnant: z.boolean(),
    injuries: z.array(z.object({ area: z.enum(INJURY_AREAS), note: text(200) })).max(7),
    medical_files: z.array(z.object({ path: z.string().max(300), name: text(120) })).max(10),
    emergency_name: text(80).min(2, "กรอกชื่อผู้ติดต่อฉุกเฉิน"),
    emergency_phone: z.string().trim().regex(/^[0-9+() -]{6,20}$/, "เบอร์โทรฉุกเฉินไม่ถูกต้อง"),
    truthful: z.literal(true, { error: "ยืนยันว่าข้อมูลเป็นความจริงก่อนบันทึก" }),
    // explicit consent for health data (PDPA s.26), asked separately from the statement above
    consent: z.literal(true, { error: "ให้ความยินยอมเก็บข้อมูลสุขภาพก่อนบันทึก โค้ชวางแผนให้ปลอดภัยได้เมื่อมีข้อมูลคัดกรอง" }),
  })
  .refine((h) => !h.parq[3] || h.conditions.length > 0 || h.condition_tags.length > 0, { message: "ระบุโรคประจำตัว (ข้อ 4)" })
  .refine((h) => !h.parq[4] || h.medications.length > 0, { message: "ระบุยาที่ทานประจำ (ข้อ 5)" });
export type IntakeHealthInput = z.infer<typeof intakeHealthSchema>;

export const intakeGoalsSchema = z.object({
  sex: z.enum(["male", "female"]),
  age: z.number().int().min(15, "อายุ 15–90 ปี").max(90, "อายุ 15–90 ปี"),
  height_cm: z.number().min(120, "ส่วนสูง 120–230 cm").max(230, "ส่วนสูง 120–230 cm"),
  weight_kg: z.number().min(25, "น้ำหนัก 25–300 kg").max(300, "น้ำหนัก 25–300 kg"),
  body_fat_pct: z.number().min(2, "ไขมัน 2–70%").max(70, "ไขมัน 2–70%").nullable(),
  bmr_kcal: z.number().int().min(500, "BMR 500–5,000").max(5000, "BMR 500–5,000").nullable(),
  activity: z.enum(["sedentary", "light", "moderate", "active", "very"]),
  goal: z.enum(["fat_loss", "recomp", "muscle_gain", "health"]),
  experience: z.enum(["beginner", "intermediate", "advanced"]),
  days_per_week: z.number().int().min(2).max(6),
  session_min: z.union([z.literal(45), z.literal(60), z.literal(75)]),
  equipment: z.enum(["gym", "home", "bodyweight"]),
  diet: z.enum(["omni", "no_pork", "no_beef", "pescatarian", "vegetarian", "vegan"]),
  allergies: z.array(z.enum(ALLERGENS)).max(8),
  allergy_other: text(200),
  dislikes: text(300),
  meals_per_day: z.union([z.literal(3), z.literal(4), z.literal(5)]),
});
export type IntakeGoalsInput = z.infer<typeof intakeGoalsSchema>;

// ---------- Phase B2–B4: supplements, athlete health, monitoring ----------
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
export const supplementSchema = z.object({
  client_id: z.uuid(),
  name: text(80).min(1, "ใส่ชื่ออาหารเสริม"),
  dose: text(60).min(1, "ใส่ขนาดที่ทาน เช่น 5 g หรือ 1 สกู๊ป"),
  timing: z.enum(["wake", "breakfast", "pre", "post", "meal", "bed"]),
  days: z.enum(["daily", "training", "rest"]),
  note: text(300),
});
export type SupplementInput = z.infer<typeof supplementSchema>;

const MARKER_KEYS = ["hct", "hb", "tc", "hdl", "ldl", "tg", "alt", "ast", "ggt", "cr", "egfr", "fbs", "a1c", "testo", "e2", "psa"] as const;
export const labSchema = z
  .object({
    id: z.uuid().nullable(),
    test_date: isoDay,
    lab_name: text(120),
    note: text(500),
    file_path: z.string().max(300).nullable(),
    values: z.partialRecord(z.enum(MARKER_KEYS), z.number().positive("ค่าต้องมากกว่า 0").nullable()),
  })
  .refine((l) => Object.values(l.values).some((v) => v != null), { message: "กรอกค่าอย่างน้อย 1 รายการ" });
export type LabInput = z.infer<typeof labSchema>;

export const bpSchema = z
  .object({
    measured_at: z.iso.datetime({ offset: true, error: "เวลาไม่ถูกต้อง" }),
    sys: z.number().int().min(60, "ตัวบน 60–260").max(260, "ตัวบน 60–260"),
    dia: z.number().int().min(30, "ตัวล่าง 30–160").max(160, "ตัวล่าง 30–160"),
    pulse: z.number().int().min(25, "ชีพจร 25–250").max(250, "ชีพจร 25–250").nullable(),
    note: text(300),
  })
  .refine((b) => b.sys > b.dia, { message: "ตัวบนต้องมากกว่าตัวล่าง" });
export type BpInput = z.infer<typeof bpSchema>;

export const medSchema = z
  .object({
    id: z.uuid().nullable(),
    name: text(120).min(1, "ใส่ชื่อยาตามฉลากหรือใบสั่งแพทย์"),
    dose: text(120),
    frequency: text(120),
    route: z.enum(["oral", "injection", "topical", "other"]),
    start_date: isoDay,
    end_date: isoDay.nullable(),
    prescriber: text(120),
    note: text(500),
  })
  .refine((m) => !m.end_date || m.end_date >= m.start_date, { message: "วันหยุดยาต้องไม่ก่อนวันเริ่ม" });
export type MedInput = z.infer<typeof medSchema>;

export const medNoteSchema = z.object({ med_id: z.uuid(), body: text(1000).min(1, "พิมพ์ข้อความ"), ask: z.boolean() });

export const copyWeekSchema = z.object({
  client_id: z.uuid(),
  from: isoDay,
  to: isoDay,
  progression: z.enum(["same", "plus", "deload"]),
  title: text(120).min(1, "ตั้งชื่อโปรแกรม"),
  notes: text(1000),
  notify: z.boolean(),
});
export type CopyWeekInput = z.infer<typeof copyWeekSchema>;

export const workoutDaySchema = z
  .object({
    workout_id: z.uuid(),
    client_id: z.uuid(),
    title: text(120),
    notes: text(1000),
    is_rest_day: z.boolean(),
    exercises: z.array(exerciseSchema).max(30),
    notify: z.boolean(),
  })
  .refine((d) => d.is_rest_day || d.exercises.length > 0, { message: "เพิ่มท่าอย่างน้อย 1 ท่า หรือตั้งเป็นวันพัก" });
export type WorkoutDayInput = z.infer<typeof workoutDaySchema>;

export const profileSchema = z.object({
  full_name: text(80).min(2, "ใส่ชื่ออย่างน้อย 2 ตัวอักษร"),
  phone: z.string().trim().regex(/^$|^[0-9+() -]{6,20}$/, "เบอร์โทรไม่ถูกต้อง"),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง";
}

// ---------- trainer approval ----------
export const trainerApplicationSchema = z.object({
  certification: text(200).min(2, "ระบุใบรับรองหรือคุณวุฒิ เช่น ISSA CPT"),
  experience_years: z.coerce.number({ error: "ใส่จำนวนปี" }).int("ใส่เป็นจำนวนปีเต็ม").min(0, "0–60 ปี").max(60, "0–60 ปี"),
  specialties: text(300),
  social_url: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "ลิงก์ต้องขึ้นต้นด้วย https://" }).max(300, "ลิงก์ยาวเกินไป")]),
  about: text(1000),
  phone: z.string().trim().regex(/^[0-9+() -]{6,20}$/, "ใส่เบอร์โทรที่ติดต่อได้"),
});

// ---------- admin: per-trainer terms ----------
const blankOr = <T extends z.ZodType>(schema: T) => z.union([z.literal("").transform(() => null), schema]);
export const trainerTermsSchema = z
  .object({
    fee_pct: blankOr(z.coerce.number({ error: "ค่าธรรมเนียม 0–50%" }).min(0, "ค่าธรรมเนียม 0–50%").max(50, "ค่าธรรมเนียม 0–50%").multipleOf(0.5, "ใช้ทีละ 0.5%")),
    hold_days: blankOr(z.coerce.number({ error: "วันรอ 0–30 วัน" }).int("วันรอเป็นจำนวนเต็ม").min(0, "วันรอ 0–30 วัน").max(30, "วันรอ 0–30 วัน")),
    rank: blankOr(z.enum(["bronze", "silver", "gold", "platinum"])),
    rank_mode: z.enum(["floor", "fixed"]),
    until: blankOr(isoDate),
    note: text(300),
  })
  .refine((t) => t.fee_pct != null || t.hold_days != null || t.rank != null, { message: "ตั้งอย่างน้อย 1 อย่าง: ค่าธรรมเนียม วันรอ หรือระดับ" });
