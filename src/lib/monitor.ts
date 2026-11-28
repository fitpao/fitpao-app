// Per-client monitoring: one snapshot answers "how is this client doing, and what should the coach do next".
// Pure (no I/O): lib/monitor-data.ts loads the rows, this file decides.
import { addDays, daysBetween, formatThaiDate, startOfWeek, toLocalISODate, weekDates } from "@/lib/dates";
import { reportDueIn } from "@/lib/report";
import { athleteAlerts, type BpLog, type LabResult, type Sex } from "@/lib/athlete";
import { weekStates, type DayState } from "@/lib/week";
import { ALLERGENS, DIETS, GOALS, INJURY_AREAS } from "@/lib/intake";
import type { Membership } from "@/lib/subscription";

export type Level = "red" | "yellow" | "green";
export const LEVEL: Record<Level, { label: string; tone: Level; hint: string }> = {
  red: { label: "ต้องดูแล", tone: "red", hint: "มีเรื่องที่ต้องจัดการก่อนลูกค้าฝึกต่อ" },
  yellow: { label: "ควรติดตาม", tone: "yellow", hint: "เริ่มหลุดแผนหรือใกล้หมดโปรแกรม" },
  green: { label: "ปกติ", tone: "green", hint: "ฝึกตามแผนและมีโปรแกรมต่อเนื่อง" },
};

/** red/yellow raise the client's level; blue is routine coach work (reply, review).
 *  kind is stable so the coach can mark a to-do as handled; safety items are never dismissible. */
export interface Flag { key: string; kind: string; clientId: string; tone: "red" | "yellow" | "blue"; text: string; action: string; href: string; dismissible: boolean }
export interface Caution { tone: "red" | "yellow" | "neutral"; text: string }

export interface MonitorIntake {
  status: "draft" | "submitted" | "clearance" | "approved";
  health_done_at: string | null;
  goal: string | null;
  sex: Sex | null;
  age: number | null;
  height_cm: number | null;
  condition_tags: string[];
  conditions: string | null;
  medications: string | null;
  pregnant: boolean;
  injuries: { area: string; note: string }[];
  allergies: string[];
  allergy_other: string | null;
  diet: string | null;
  dislikes: string | null;
}
export interface MonitorWorkout {
  id: string;
  scheduled_date: string;
  title: string;
  is_rest_day: boolean;
  exercises: number;
  checkin: { completed_at: string; rating: number | null; client_note: string | null } | null;
}
export interface MonitorInput {
  clientId: string;
  today: string;
  startedAt: string;
  member: Membership;
  intake: MonitorIntake | null;
  /** workouts from 14 days back to the end of next week */
  workouts: MonitorWorkout[];
  /** last date with any workout (may be beyond the window) */
  lastPlanned: string | null;
  mealPlanToday: { target_calories: number | null } | null;
  mealPlanSoon: boolean;
  mealPhotos7: number;
  mealPhotosToReview: number;
  pendingClipId: string | null;
  pendingClips: number;
  unread: number;
  /** oldest → newest */
  body: { log_date: string; weight_kg: number }[];
  lastReportAt: string | null;
  labs: LabResult[];
  bps: Pick<BpLog, "measured_at" | "sys" | "dia">[];
  /** kinds the coach marked as handled, still inside the snooze window */
  snoozed: Set<string>;
  /** timestamps of anything the client did (check-ins, photos, messages, logs) */
  activity: string[];
  /** the admin's athlete switch (feature_switches); off = no athlete flags or alerts */
  athleteOn: boolean;
}

export interface Snapshot {
  clientId: string;
  level: Level;
  flags: Flag[];
  hidden: Flag[];
  cautions: Caution[];
  /** this week + next week (14 days) */
  timeline: { date: string; state: DayState; title: string; workoutId: string | null }[];
  adherence: { done: number; due: number; pct: number | null };
  missed7: number;
  lastPlanned: string | null;
  nextWeekPlanned: boolean;
  weight: { latest: number; date: string; delta: number | null; onTrack: boolean | null } | null;
  lastActive: string | null;
  lastCheckin: { date: string; title: string; rating: number | null; note: string | null } | null;
  athlete: boolean;
  goal: string | null;
  profile: string | null;
  mealKcal: number | null;
  hasMealPlan: boolean;
  photos7: number;
}

const GOAL_LABEL: Record<string, string> = Object.fromEntries(Object.entries(GOALS).map(([k, v]) => [k, v.label]));
const ALLERGY_LABEL: Record<string, string> = ALLERGENS;
const DIET_LABEL: Record<string, string> = Object.fromEntries(Object.entries(DIETS).filter(([k]) => k !== "omni"));
const INJURY_LABEL: Record<string, string> = INJURY_AREAS;
const PAIN = /เจ็บ|ปวด|ตึง|บิด|บาดเจ็บ|ชา/;

export function snapshot(i: MonitorInput): Snapshot {
  const { clientId: id, today, member, intake: it } = i;
  const base = `/trainer/clients/${id}`;
  const healthDone = !!it && (it.status !== "draft" || !!it.health_done_at);
  const mon = startOfWeek(today);
  const nextMon = addDays(mon, 7);
  const ws = [...i.workouts].sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
  const done = (w: MonitorWorkout) => !!w.checkin;

  const dates = [...weekDates(today), ...weekDates(nextMon)];
  const states = weekStates(dates, today, ws.map((w) => ({ scheduled_date: w.scheduled_date, is_rest_day: w.is_rest_day, done: done(w) })));
  const timeline = states.map((s) => {
    const w = ws.find((x) => x.scheduled_date === s.date);
    return { ...s, title: w?.title ?? "", workoutId: w?.id ?? null };
  });

  const due = ws.filter((w) => !w.is_rest_day && w.scheduled_date >= addDays(today, -14) && w.scheduled_date < today);
  const doneN = due.filter(done).length;
  const missed7 = ws.filter((w) => !w.is_rest_day && !done(w) && w.scheduled_date >= addDays(today, -7) && w.scheduled_date < today).length;
  const nextWeekPlanned = ws.some((w) => w.scheduled_date >= nextMon && w.scheduled_date <= addDays(nextMon, 6));

  // weight trend: latest vs the reading ~3–4 weeks earlier
  let weight: Snapshot["weight"] = null;
  if (i.body.length) {
    const last = i.body[i.body.length - 1];
    const ref = i.body.filter((l) => l.log_date <= addDays(last.log_date, -21)).pop() ?? (i.body.length > 1 ? i.body[0] : null);
    const delta = ref ? Math.round((Number(last.weight_kg) - Number(ref.weight_kg)) * 10) / 10 : null;
    let onTrack: boolean | null = null;
    if (delta != null && it?.goal) {
      if (it.goal === "fat_loss") onTrack = delta <= 0;
      else if (it.goal === "muscle_gain") onTrack = delta >= 0;
      else onTrack = Math.abs(delta) <= 1.5 || delta < 0;
    }
    weight = { latest: Number(last.weight_kg), date: last.log_date, delta, onTrack };
  }

  const checked = ws.filter(done).sort((a, b) => b.checkin!.completed_at.localeCompare(a.checkin!.completed_at));
  const lastCheckin = checked[0] ? { date: checked[0].scheduled_date, title: checked[0].title, rating: checked[0].checkin!.rating, note: checked[0].checkin!.client_note } : null;
  const lastActive = [...i.activity].sort().pop() ?? null;
  const athlete = i.athleteOn && member.current?.package.tier === "athlete";

  // ---- to-dos, most urgent first
  const all: Flag[] = [];
  const add = (kind: string, dismissible: boolean, f: Pick<Flag, "tone" | "text" | "action" | "href">) =>
    all.push({ ...f, kind, dismissible, clientId: id, key: `${id}-${kind}` });
  const holdPlan = it?.status === "clearance" || it?.status === "submitted";
  if (it?.status === "clearance") add("clearance", false, { tone: "red", text: "รอใบรับรองแพทย์ก่อนเริ่มฝึก (PAR-Q+)", action: "ตรวจแบบประเมิน", href: `${base}/intake` });
  if (it?.status === "submitted") add("intake-review", false, { tone: "yellow", text: "ส่งแบบประเมินแล้ว รอโค้ชตรวจและจัดแผน", action: "จัดแผน", href: `${base}/intake` });
  if (!healthDone) add("health", true, { tone: "yellow", text: "ยังไม่ได้ทำแบบประเมินสุขภาพ PAR-Q+", action: "ทักแชท", href: `/trainer/chat/${id}` });
  // renewal: quiet for 3 days after the coach invites the client to renew
  const nudged = !!member.nudgedAt && daysBetween(toLocalISODate(member.nudgedAt), today) < 3;
  if (!member.current && !member.next)
    add("sub-none", true, member.expired
      ? { tone: "red", text: "แพ็กเกจหมดแล้ว", action: "ชวนต่ออายุ", href: `${base}/report` }
      : { tone: "red", text: "ยังไม่ได้ซื้อแพ็กเกจ", action: "ทักแชท", href: `/trainer/chat/${id}` });
  else if (member.renewDue && !nudged)
    add("sub-soon", true, { tone: "yellow", text: `แพ็กเกจหมดใน ${member.daysLeft} วัน${member.until ? ` (${formatThaiDate(toLocalISODate(member.until))})` : ""}`, action: "ชวนต่ออายุ", href: `${base}/report` });
  if (missed7 >= 2) add("missed-many", true, { tone: "red", text: `ขาดฝึก ${missed7} ครั้งใน 7 วัน`, action: "ทักไปถาม", href: `/trainer/chat/${id}` });
  else if (missed7 === 1) add("missed-one", true, { tone: "yellow", text: "ขาดฝึก 1 ครั้งใน 7 วัน", action: "ดูผลฝึก", href: `${base}#workouts` });
  if (!holdPlan && healthDone) {
    if (!i.lastPlanned || i.lastPlanned < today) add("no-program", true, { tone: "red", text: "ไม่มีโปรแกรมฝึกตั้งแต่วันนี้", action: "จัดโปรแกรม", href: `${base}/programs/new` });
    else if (daysBetween(today, i.lastPlanned) <= 4) add("next-week", true, { tone: "yellow", text: `โปรแกรมหมด ${formatThaiDate(i.lastPlanned)} ยังไม่มีสัปดาห์ถัดไป`, action: "จัดสัปดาห์หน้า", href: `${base}#program` });
  }
  const pain = checked.find((w) => w.scheduled_date >= addDays(today, -7) && PAIN.test(w.checkin!.client_note ?? ""));
  if (pain) add(`pain-${pain.id.slice(0, 8)}`, true, { tone: "yellow", text: `แจ้งอาการ: “${pain.checkin!.client_note}”`, action: "ดูวันนั้น", href: `${base}#workouts` });
  if (!holdPlan && healthDone && !i.mealPlanToday && !i.mealPlanSoon) add("no-meal", true, { tone: "yellow", text: "ไม่มีแผนอาหารสัปดาห์นี้", action: "จัดแผนอาหาร", href: `${base}/meal-plans/new` });
  if (weight?.onTrack === false && weight.delta != null)
    add("weight-off", true, { tone: "yellow", text: `น้ำหนักสวนเป้า (${weight.delta > 0 ? "+" : ""}${weight.delta} kg)`, action: "ดูแผนอาหาร", href: `${base}#body` });
  // athlete package: blood tests and blood pressure the client logged (red = see a doctor, never dismissible)
  if (athlete) {
    const al = athleteAlerts(i.labs, i.bps, it?.sex ?? "male", today);
    al.filter((a) => a.tone === "red").forEach((a) => add(`athlete-${a.key}`, false, { tone: "red", text: `${a.title}: ${a.detail}`, action: "ดูผลตรวจ", href: `${base}/athlete` }));
    const y = al.filter((a) => a.tone === "yellow");
    if (y.length) add("athlete-watch", true, { tone: "yellow", text: `ผลตรวจควรติดตาม: ${y.map((a) => a.title.replace("ผิดปกติ", "")).join(", ")}`, action: "ดูผลตรวจ", href: `${base}/athlete` });
  }
  if (member.current && !holdPlan && reportDueIn(i.lastReportAt, i.startedAt, today) <= 0)
    add("report-due", true, { tone: "blue", text: i.lastReportAt ? "ถึงรอบส่งสรุปความคืบหน้ารายเดือน" : "ครบเดือนแรก ส่งสรุปความคืบหน้าให้ลูกค้า", action: "ทำสรุป", href: `${base}/report` });
  if (i.pendingClips) add("clips", false, { tone: "blue", text: `คลิปรอตรวจ ${i.pendingClips}`, action: "ตรวจฟอร์ม", href: i.pendingClipId ? `/trainer/form-checks/${i.pendingClipId}` : "/trainer/form-checks" });
  if (i.mealPhotosToReview) add("photos", false, { tone: "blue", text: `รูปอาหารรอคอมเมนต์ ${i.mealPhotosToReview}`, action: "คอมเมนต์", href: `${base}#meals` });
  if (i.unread) add("unread", false, { tone: "blue", text: `ข้อความใหม่ ${i.unread}`, action: "ตอบแชท", href: `/trainer/chat/${id}` });
  if (healthDone && (!weight || daysBetween(weight.date, today) > 14))
    add("weigh", true, { tone: "blue", text: weight ? `ไม่ได้บันทึกน้ำหนัก ${daysBetween(weight.date, today)} วัน` : "ยังไม่เคยบันทึกน้ำหนักหรือ BIA", action: "ทักแชท", href: `/trainer/chat/${id}` });

  const flags = all.filter((f) => !(f.dismissible && i.snoozed.has(f.kind)));
  const hidden = all.filter((f) => f.dismissible && i.snoozed.has(f.kind));
  const level: Level = flags.some((f) => f.tone === "red") ? "red" : flags.some((f) => f.tone === "yellow") ? "yellow" : "green";

  // ---- what the coach must keep in mind while editing program and meals
  const cautions: Caution[] = [];
  if (it) {
    it.condition_tags.forEach((c) => cautions.push({ tone: "yellow", text: c }));
    if (it.conditions?.trim()) cautions.push({ tone: "yellow", text: it.conditions.trim() });
    if (it.medications?.trim()) cautions.push({ tone: "yellow", text: `ยา: ${it.medications.trim()}` });
    if (it.pregnant) cautions.push({ tone: "yellow", text: "ตั้งครรภ์/หลังคลอด" });
    it.injuries.forEach((x) => cautions.push({ tone: "yellow", text: `${INJURY_LABEL[x.area] ?? x.area}${x.note ? `: ${x.note}` : ""}` }));
    it.allergies.forEach((a) => cautions.push({ tone: "red", text: `แพ้${ALLERGY_LABEL[a] ?? a}` }));
    if (it.allergy_other?.trim()) cautions.push({ tone: "red", text: `แพ้${it.allergy_other.trim()}` });
    if (it.diet && DIET_LABEL[it.diet]) cautions.push({ tone: "neutral", text: DIET_LABEL[it.diet] });
    if (it.dislikes?.trim()) cautions.push({ tone: "neutral", text: `ไม่ทาน ${it.dislikes.trim()}` });
  }
  const profile = it?.age && it.sex ? `${it.sex === "male" ? "ชาย" : "หญิง"} ${it.age} ปี${it.height_cm ? ` · ${Number(it.height_cm)} cm` : ""}` : null;

  return {
    clientId: id, level, flags, hidden, cautions, timeline,
    adherence: { done: doneN, due: due.length, pct: due.length ? Math.round((doneN / due.length) * 100) : null },
    missed7, lastPlanned: i.lastPlanned, nextWeekPlanned, weight, lastActive, lastCheckin, athlete,
    goal: it && it.status !== "draft" && it.goal ? GOAL_LABEL[it.goal] ?? null : null, profile,
    mealKcal: i.mealPlanToday?.target_calories ?? null, hasMealPlan: !!i.mealPlanToday, photos7: i.mealPhotos7,
  };
}

/** "3 ชม.ที่แล้ว", "เมื่อวาน", "5 วันก่อน" */
export function ago(ts: string | null, now = Date.now()) {
  if (!ts) return "ยังไม่มีความเคลื่อนไหว";
  const h = Math.floor((now - new Date(ts).getTime()) / 3_600_000);
  if (h < 1) return "เมื่อสักครู่";
  if (h < 24) return `${h} ชม.ที่แล้ว`;
  const d = Math.floor(h / 24);
  return d === 1 ? "เมื่อวาน" : `${d} วันก่อน`;
}

export const SNOOZE_DAYS = 3;

// ================================================================ copy a week forward (the database does the copy)
export type Progression = "same" | "plus" | "deload";
export const PROGRESSION: Record<Progression, { label: string; hint: string }> = {
  same: { label: "เท่าเดิม", hint: "น้ำหนัก เซ็ต และครั้งเหมือนเดิมทุกท่า" },
  plus: { label: "เพิ่มน้ำหนัก", hint: "ท่าที่ 40 kg ขึ้นไปเพิ่ม 2.5 kg ท่าที่เบากว่าเพิ่ม 1 kg" },
  deload: { label: "Deload", hint: "ลดน้ำหนัก 10% และลด 1 เซ็ต (ไม่ต่ำกว่า 2) ให้ร่างกายฟื้นตัว" },
};
/** Mirror of the weight rule in public.copy_week(), for previews */
export function progressWeight(w: number | null, p: Progression): number | null {
  if (w == null || w === 0 || p === "same") return w;
  if (p === "plus") return w + (w >= 40 ? 2.5 : 1);
  return w >= 40 ? Math.round((w * 0.9) / 2.5) * 2.5 : Math.max(0.5, Math.round((w * 0.9) / 0.5) * 0.5);
}
/** "Upper/Lower สัปดาห์ที่ 3" → "Upper/Lower สัปดาห์ที่ 4"; other titles get " (ต่อ)" */
export const nextTitle = (t: string) =>
  /(สัปดาห์ที่|week|wk|W)\s*(\d+)/i.test(t)
    ? t.replace(/(สัปดาห์ที่|week|wk|W)\s*(\d+)/i, (_, w: string, n: string) => `${w}${/^W$/i.test(w) ? "" : " "}${Number(n) + 1}`)
    : `${t} (ต่อ)`;
