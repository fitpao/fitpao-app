import type { MealSlot, PlanPeriod, SubscriptionStatus } from "@/types/db";

export const PERIOD_LABELS: Record<PlanPeriod, string> = {
  daily: "รายวัน",
  weekly: "รายสัปดาห์",
  monthly: "รายเดือน",
};

export const MEAL_SLOTS: { value: MealSlot; label: string }[] = [
  { value: "breakfast", label: "มื้อเช้า" },
  { value: "pre_workout", label: "ก่อนฝึก" },
  { value: "lunch", label: "มื้อกลางวัน" },
  { value: "snack", label: "ของว่าง" },
  { value: "post_workout", label: "หลังฝึก" },
  { value: "dinner", label: "มื้อเย็น" },
];
export const MEAL_SLOT_LABEL = Object.fromEntries(MEAL_SLOTS.map((s) => [s.value, s.label])) as Record<MealSlot, string>;
export const MEAL_SLOT_ORDER = Object.fromEntries(MEAL_SLOTS.map((s, i) => [s.value, i])) as Record<MealSlot, number>;

export const SUBSCRIPTION_LABEL: Record<SubscriptionStatus, string> = {
  pending: "รอชำระเงิน",
  active: "ใช้งานอยู่",
  past_due: "ค้างชำระ",
  canceled: "ยกเลิกแล้ว",
  expired: "หมดอายุ",
};

/** รายชื่อท่าสำหรับ autocomplete ในหน้าสร้างโปรแกรม — เพิ่ม/ลดได้ หรือย้ายไปเป็นตารางในฐานข้อมูล */
export const EXERCISE_LIBRARY = [
  "Back Squat", "Front Squat", "Goblet Squat", "Bulgarian Split Squat", "Leg Press", "Hack Squat",
  "Romanian Deadlift", "Conventional Deadlift", "Sumo Deadlift", "Hip Thrust", "Glute Bridge",
  "Walking Lunge", "Leg Extension", "Lying Leg Curl", "Seated Leg Curl", "Standing Calf Raise",
  "Bench Press", "Incline Bench Press", "Incline Dumbbell Press", "Dumbbell Fly", "Cable Crossover",
  "Push-up", "Dips", "Overhead Press", "Seated Dumbbell Press", "Lateral Raise", "Rear Delt Fly",
  "Face Pull", "Pull-up", "Lat Pulldown", "Barbell Row", "Seated Cable Row", "One-arm Dumbbell Row",
  "Chest-supported Row", "Barbell Curl", "Hammer Curl", "Preacher Curl", "Triceps Pushdown",
  "Overhead Triceps Extension", "Skull Crusher", "Plank", "Hanging Leg Raise", "Cable Crunch",
  "Farmer's Carry", "Treadmill Incline Walk", "Rowing Machine", "Assault Bike",
];
