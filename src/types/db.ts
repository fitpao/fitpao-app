// Row types ที่ตรงกับ supabase/migrations
// โปรเจกต์จริงแนะนำให้ generate อัตโนมัติ: `npx supabase gen types typescript --linked > src/types/supabase.ts`

export type UserRole = "trainer" | "client" | "admin";
export type PlanPeriod = "daily" | "weekly" | "monthly";
export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack" | "pre_workout" | "post_workout";
export type FormCheckStatus = "pending" | "reviewed";
export type SubscriptionStatus = "pending" | "active" | "past_due" | "canceled" | "expired";
export type PaymentStatus = "pending" | "succeeded" | "failed" | "refunded";

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  invite_code: string | null;
  created_at: string;
  /** set by an admin; the account is also banned in Supabase Auth */
  suspended_at: string | null;
  suspended_reason: string | null;
  /** trainers wait for an admin; everyone else is approved at sign-up */
  approved_at: string | null;
  /** personal data erased on request (PDPA); the account stays suspended */
  erased_at: string | null;
  /** documents accepted, e.g. 'terms@1.0,privacy@1.0' (lib/legal.ts); written only by the database */
  legal_accepted: string | null;
}

export interface CoachingRelationship {
  id: string;
  trainer_id: string;
  client_id: string;
  status: "active" | "paused" | "ended";
  started_at: string;
}

export interface Program {
  id: string;
  trainer_id: string;
  client_id: string;
  title: string;
  period: PlanPeriod;
  start_date: string;
  end_date: string;
  notes: string | null;
  created_at: string;
}

export interface Workout {
  id: string;
  program_id: string;
  client_id: string;
  scheduled_date: string;
  title: string;
  notes: string | null;
  is_rest_day: boolean;
  position: number;
}

export interface WorkoutExercise {
  id: string;
  workout_id: string;
  position: number;
  name: string;
  sets: number;
  reps: string;
  weight_kg: number | null;
  rest_seconds: number | null;
  tempo: string | null;
  notes: string | null;
}

export interface WorkoutCheckin {
  workout_id: string;
  client_id: string;
  completed_at: string;
  rating: number | null;
  client_note: string | null;
}

export interface SetLog {
  id: string;
  workout_exercise_id: string;
  client_id: string;
  set_number: number;
  reps: number | null;
  weight_kg: number | null;
  rpe: number | null;
  logged_at: string;
}

export interface MealPlan {
  id: string;
  trainer_id: string;
  client_id: string;
  title: string;
  period: PlanPeriod;
  start_date: string;
  end_date: string;
  target_calories: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  notes: string | null;
}

export interface Meal {
  id: string;
  meal_plan_id: string;
  client_id: string;
  scheduled_date: string;
  slot: MealSlot;
  position: number;
  name: string;
  description: string | null;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

export interface MealLog {
  id: string;
  client_id: string;
  meal_id: string | null;
  log_date: string;
  photo_path: string;
  client_note: string | null;
  trainer_feedback: string | null;
  feedback_at: string | null;
  created_at: string;
}

export interface FormCheck {
  id: string;
  client_id: string;
  exercise_name: string;
  video_path: string;
  client_note: string | null;
  status: FormCheckStatus;
  score: number | null;
  summary: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface FormCheckComment {
  id: string;
  form_check_id: string;
  author_id: string;
  body: string;
  video_time_seconds: number | null;
  created_at: string;
}

export interface Message {
  id: string;
  relationship_id: string;
  sender_id: string;
  body: string | null;
  image_path: string | null;
  read_at: string | null;
  created_at: string;
  /** coach attachments: a monthly report card and/or a "renew package" button */
  report_id: string | null;
  renew_invite: boolean;
}

export interface Package {
  id: string;
  name: string;
  duration_months: number;
  price_satang: number;
  description: string | null;
  features: string[];
  is_active: boolean;
  sort_order: number;
  /** athlete = adds the athlete health tab (blood tests, blood pressure, prescriptions) */
  tier: "standard" | "athlete";
}

export interface Subscription {
  id: string;
  client_id: string;
  package_id: string;
  status: SubscriptionStatus;
  current_period_start: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  created_at: string;
  renewal_nudged_at: string | null;
  /** athlete upgrade of a running standard package (ends with it; not a renewal) */
  upgrade_of: string | null;
}

export interface Payment {
  id: string;
  subscription_id: string;
  client_id: string;
  amount_satang: number;
  currency: string;
  provider: string;
  provider_ref: string | null;
  status: PaymentStatus;
  paid_at: string | null;
  created_at: string;
  /** trainer share, frozen when the payment succeeds (rank at that moment) */
  trainer_id: string | null;
  /** RC2569-000001, given by the database when the payment succeeds */
  receipt_no: string | null;
  fee_pct: number | null;
  hold_days: number | null;
}
/** columns users may select (raw_event / provider_ref / the coach's fee stay server-side; coaches use rpc my_earnings) */
export const PAYMENT_COLUMNS = "id, subscription_id, client_id, amount_satang, currency, provider, status, paid_at, created_at, trainer_id, receipt_no";
export type PaymentRow = Omit<Payment, "provider_ref" | "fee_pct" | "hold_days">;
/** one row of rpc my_earnings(): a coach's own succeeded payments with the fee locked at payment time */
export interface EarningRow { id: string; client_id: string; client_name: string | null; amount_satang: number; status: PaymentStatus; paid_at: string; fee_pct: number | null; hold_days: number | null }

export interface BodyLog {
  id: string;
  client_id: string;
  log_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  muscle_kg: number | null;
  waist_cm: number | null;
  hip_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  note: string | null;
  photo_path: string | null;
  created_at: string;
}

/** numbers frozen when the coach sends the monthly report */
export interface ReportStats {
  planned: number;
  done: number;
  volumeKg: number;
  lifts: { name: string; from: number; to: number }[];
  weight: [number, number] | null;
  waist: [number, number] | null;
  bodyFat: [number, number] | null;
  mealPhotoDays: number;
  formChecks: number;
  goal?: string;
  /** supplement doses ticked / due in the window (absent when none were recommended) */
  supps?: { due: number; taken: number };
}
export interface ProgressReport {
  id: string;
  trainer_id: string;
  client_id: string;
  period_start: string;
  period_end: string;
  month_no: number;
  stats: ReportStats;
  note: string;
  next_goals: string[];
  renew_invite: boolean;
  read_at: string | null;
  created_at: string;
}

export type BankCode = "kbank" | "scb" | "bbl" | "ktb" | "bay" | "ttb" | "gsb" | "uob";
export interface TrainerBankAccount {
  trainer_id: string;
  bank_code: BankCode;
  account_last4: string;
  holder_name: string;
  updated_at: string;
}
export interface Payout {
  id: string;
  trainer_id: string;
  amount_satang: number;
  bank_code: BankCode;
  account_last4: string;
  status: "processing" | "paid" | "failed";
  failure_reason: string | null;
  requested_at: string;
  paid_at: string | null;
}
export interface Balance {
  available: number;
  pending: number;
  processing: number;
  paid_out: number;
}

// ผลลัพธ์ query แบบ nested ที่ใช้บ่อย
export type WorkoutWithExercises = Workout & {
  workout_exercises: (WorkoutExercise & { set_logs: SetLog[] })[];
  workout_checkins: WorkoutCheckin | null;
};

export type IntakeStatus = "draft" | "submitted" | "clearance" | "approved";
export type ScreeningLevel = "clear" | "adjusted" | "review" | "clearance";
export interface ClientIntake {
  client_id: string;
  parq: boolean[];
  condition_tags: string[];
  conditions: string | null;
  medications: string | null;
  surgeries: string | null;
  pregnant: boolean;
  injuries: { area: string; note: string }[];
  medical_files: { path: string; name: string }[];
  emergency_name: string | null;
  emergency_phone: string | null;
  consent_at: string | null;
  health_done_at: string | null;
  sex: "male" | "female" | null;
  age: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  body_fat_pct: number | null;
  bmr_kcal: number | null;
  activity: string | null;
  goal: string | null;
  experience: string | null;
  days_per_week: number | null;
  session_min: number | null;
  equipment: string | null;
  diet: string | null;
  allergies: string[];
  allergy_other: string | null;
  dislikes: string | null;
  meals_per_day: number | null;
  screening_level: ScreeningLevel;
  screening_reasons: string[];
  status: IntakeStatus;
  submitted_at: string | null;
  clearance_received_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  updated_at: string;
}
