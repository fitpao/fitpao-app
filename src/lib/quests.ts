/**
 * เช็คอินยิมและภารกิจ (phase 3, step 5): the rules shared by the server, the pages and the tests
 * (no database code; browser-safe; tested in quests.test.ts). Ported from the demo's quests.ts.
 *
 *  - check in   QR on a partner gym's counter screen (changes every minute), or the phone's position within
 *               VISIT_RADIUS_M of the gym's pin (counts once a workout is logged or a session is done that day).
 *               Once per gym per day. A session done with a trainer at a gym counts as a visit there too.
 *  - held       a jump from the last gym faster than MAX_SPEED → flagged until the admin decides
 *  - XP         from real events only (sessions done, workouts logged, full weeks, visits, quests) — never weight,
 *               body fat or anything health-related; levels from the total
 *  - quests     week / month / once; a gym's quest gives a reward its staff confirm at the counter (once)
 *  - boards     players who opted in, by nickname; a gym's board shows earlier days only (never "who is here now")
 */
import { addDays, startOfWeek } from "@/lib/dates";
import { metres, type LatLng } from "@/lib/geo";
import { CODE_ALPHABET } from "@/lib/gym";
import type { SessionStatus } from "@/lib/onsite";
import { retestUps, type TestRow } from "@/lib/fitness";

export const XP = { session: 10, workout: 10, streak: 25, visit: 5, visitGps: 3, newGym: 15, newGymGps: 10, assessment: 20, retest: 30 } as const;
export const LEVELS = [
  { min: 0, name: "มือใหม่" }, { min: 100, name: "ขาประจำ" }, { min: 300, name: "นักล่ายิม" },
  { min: 600, name: "สายแกร่ง" }, { min: 1000, name: "ตัวจริง" }, { min: 1600, name: "ตำนานฟิตเป้า" },
];
/** how fast a person can move between two check-ins before the second one is held for the admin (km/h) */
export const MAX_SPEED = 120;
export const VISIT_RADIUS_M = 150;
/** a phone that reports its position this loosely can't prove it's at the gym */
export const MAX_ACCURACY_M = 300;
/** two buddies count together when both check in at the same gym within this many minutes */
export const BUDDY_MIN = 90;
export const MAX_FRIENDS = 30;
/** days a gym reward can be used after the quest is finished */
export const REWARD_DAYS = 60;
export const MAX_GYM_QUESTS = 3;

export function levelInfo(xp: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].min) i++;
  const next = LEVELS[i + 1]?.min ?? null;
  return { level: i + 1, name: LEVELS[i].name, min: LEVELS[i].min, next, nextName: LEVELS[i + 1]?.name ?? null, pct: next ? Math.round(((xp - LEVELS[i].min) / (next - LEVELS[i].min)) * 100) : 100 };
}

// ---------------------------------------------------------------- facts (what the server loads for one client)
export type VisitMethod = "qr" | "gps" | "session";
export type VisitStatus = "ok" | "pending" | "flagged" | "void";
export interface Visit { id: string; gymId: string; at: string; day: string; method: VisitMethod; status: VisitStatus; distance?: number | null }
export interface SessionFact { id: string; gymId: string | null; day: string; at: string; status: SessionStatus }
export interface ClaimFact { questId: string; period: string; xp: number; day: string }
export interface Facts { visits: Visit[]; sessions: SessionFact[]; workoutDays: string[]; claims: ClaimFact[]; tests?: TestRow[] }
export const noFacts = (): Facts => ({ visits: [], sessions: [], workoutDays: [], claims: [], tests: [] });

/** trained that day: a workout logged, or a session done with a trainer */
export const trainedOn = (f: Facts, day: string) => f.workoutDays.includes(day) || f.sessions.some((s) => s.day === day && s.status === "done");

/** every check-in, oldest first: own ones (location ones count once trained that day) + sessions done at a gym */
export function visitsOf(f: Facts): Visit[] {
  const own = f.visits.map((v) => (v.status === "pending" && trainedOn(f, v.day) ? { ...v, status: "ok" as const } : v));
  const sessions: Visit[] = f.sessions
    .filter((s) => s.gymId && s.status === "done")
    .map((s) => ({ id: `s-${s.id}`, gymId: s.gymId!, at: s.at, day: s.day, method: "session", status: "ok" }));
  return [...own, ...sessions].sort((a, b) => a.at.localeCompare(b.at));
}
/** visits that earn: ok, the first one per gym per day */
export function countedVisits(f: Facts) {
  const seen = new Set<string>();
  return visitsOf(f).filter((v) => {
    if (v.status !== "ok") return false;
    const k = `${v.gymId}|${v.day}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
export const visitXp = (v: Pick<Visit, "method">, firstAtGym: boolean) =>
  v.method === "gps" ? XP.visitGps + (firstAtGym ? XP.newGymGps : 0) : XP.visit + (firstAtGym ? XP.newGym : 0);

/** days with real training: a workout logged, a session done, or a counted gym check-in */
export function trainingDays(f: Facts) {
  const s = new Set<string>(f.workoutDays);
  f.sessions.forEach((x) => x.status === "done" && s.add(x.day));
  countedVisits(f).forEach((v) => s.add(v.day));
  return s;
}

export interface XpEvent { day: string; xp: number; label: string }
export function xpEvents(f: Facts, today: string, questTitle: (id: string) => string = () => "", gymName: (id: string) => string = () => "ยิม"): XpEvent[] {
  const ev: XpEvent[] = [];
  f.sessions.filter((s) => s.status === "done").forEach((s) => ev.push({ day: s.day, xp: XP.session, label: "เทรนกับเทรนเนอร์ (ยืนยันแล้ว)" }));
  [...new Set(f.workoutDays)].forEach((d) => ev.push({ day: d, xp: XP.workout, label: "บันทึกการฝึกออนไลน์" }));
  // a full week: at least 3 training days in a finished Monday–Sunday week (the last 12 weeks)
  const days = trainingDays(f);
  for (let w = 1; w <= 12; w++) {
    const mon = addDays(startOfWeek(today), -7 * w);
    const n = [0, 1, 2, 3, 4, 5, 6].filter((i) => days.has(addDays(mon, i))).length;
    if (n >= 3) ev.push({ day: addDays(mon, 6), xp: XP.streak, label: `ฝึกครบสัปดาห์ (${n} วัน)` });
  }
  const seenGym = new Set<string>();
  countedVisits(f).forEach((v) => {
    const first = !seenGym.has(v.gymId);
    seenGym.add(v.gymId);
    ev.push({ day: v.day, xp: visitXp(v, first), label: `เช็คอิน${gymName(v.gymId)}${first ? " (ยิมใหม่)" : ""}` });
  });
  (f.tests ?? []).forEach((t) => ev.push({ day: t.day, xp: XP.assessment, label: "ทดสอบสมรรถภาพกับเทรนเนอร์" }));
  retestUps(f.tests ?? []).forEach((r) => ev.push({ day: r.day, xp: XP.retest, label: `ทดสอบซ้ำดีขึ้น: ${r.tests.join(", ")}` }));
  f.claims.forEach((c) => ev.push({ day: c.day, xp: c.xp, label: `ภารกิจสำเร็จ: ${questTitle(c.questId)}` }));
  return ev.sort((a, b) => b.day.localeCompare(a.day));
}
export function xpOf(f: Facts, today: string, questTitle?: (id: string) => string, gymName?: (id: string) => string) {
  const events = xpEvents(f, today, questTitle, gymName);
  const month = today.slice(0, 7);
  return { total: events.reduce((a, e) => a + e.xp, 0), month: events.filter((e) => e.day.slice(0, 7) === month).reduce((a, e) => a + e.xp, 0), events };
}

// ---------------------------------------------------------------- quests
export type QuestMetric = "new_gyms" | "partner_gyms" | "train_days" | "no_miss" | "buddy" | "checkin_days" | "gym_visits" | "week_days" | "retest_up";
export type QuestPeriod = "week" | "month" | "once";
export type QuestKind = "explore" | "consistency" | "progress" | "buddy" | "season" | "gym" | "sponsor";
export interface Quest {
  id: string; code: string | null; kind: QuestKind; title: string; description: string; metric: QuestMetric; target: number; period: QuestPeriod; xp: number;
  gym_id: string | null; reward_kind: "daypass" | "discount" | null; reward_label: string | null; active: boolean;
  /** sponsor quests: the partner shown as the sponsor, and the partner's code given when finished */
  partner_id?: string | null; reward_voucher_id?: string | null;
}
export const KIND_LABEL: Record<QuestKind, string> = { explore: "สำรวจ", consistency: "สม่ำเสมอ", progress: "พัฒนาการ", buddy: "ชวนกัน", season: "ซีซัน", gym: "ยิมพันธมิตร", sponsor: "สปอนเซอร์" };
export const PERIOD_LABEL: Record<QuestPeriod, string> = { week: "รีเซ็ตทุกสัปดาห์", month: "รีเซ็ตทุกเดือน", once: "ครั้งเดียว" };
/** what the admin can make a seasonal quest out of (the period follows the metric) */
export const SEASON_METRICS: Record<"checkin_days" | "new_gyms" | "train_days" | "week_days", { label: string; period: QuestPeriod; max: number }> = {
  checkin_days: { label: "เช็คอินยิม N วันในเดือน", period: "month", max: 28 },
  new_gyms: { label: "เช็คอินยิมใหม่ N แห่งในเดือน", period: "month", max: 10 },
  train_days: { label: "ฝึก N วันใน 4 สัปดาห์", period: "month", max: 28 },
  week_days: { label: "ฝึก N วันในสัปดาห์", period: "week", max: 7 },
};

export const periodOf = (p: QuestPeriod, today: string) => (p === "month" ? today.slice(0, 7) : p === "week" ? startOfWeek(today) : "once");

/** days this month a client and a buddy (both added each other) checked in at the same gym within BUDDY_MIN */
export function buddyDays(mine: Facts, buddies: Facts[], month: string) {
  const out = new Set<string>();
  const own = countedVisits(mine).filter((v) => v.day.startsWith(month));
  for (const b of buddies) {
    const theirs = countedVisits(b);
    for (const v of own) if (theirs.some((t) => t.gymId === v.gymId && t.day === v.day && Math.abs(Date.parse(t.at) - Date.parse(v.at)) <= BUDDY_MIN * 60_000)) out.add(v.day);
  }
  return [...out].sort();
}

export interface QuestCtx { today: string; partnerGyms: string[]; buddies?: Facts[] }
export function questProgress(f: Facts, q: Pick<Quest, "id" | "metric" | "target" | "period" | "gym_id">, ctx: QuestCtx) {
  const { today } = ctx;
  const month = today.slice(0, 7);
  const counted = countedVisits(f);
  let value = 0, broken = false, note = "";
  switch (q.metric) {
    case "new_gyms": {
      const before = new Set(counted.filter((v) => v.day < `${month}-01`).map((v) => v.gymId));
      value = new Set(counted.filter((v) => v.day.startsWith(month) && !before.has(v.gymId)).map((v) => v.gymId)).size;
      break;
    }
    case "partner_gyms": value = new Set(counted.filter((v) => ctx.partnerGyms.includes(v.gymId)).map((v) => v.gymId)).size; break;
    case "train_days": value = [...trainingDays(f)].filter((d) => d > addDays(today, -28) && d <= today).length; break;
    case "no_miss": {
      const mine = f.sessions.filter((s) => s.day.startsWith(month) && s.day <= today);
      value = mine.filter((s) => s.status === "done").length;
      broken = mine.some((s) => s.status === "no_show_client");
      if (broken) note = "ขาดนัดในเดือนนี้แล้ว เริ่มใหม่เดือนหน้า";
      break;
    }
    case "buddy": value = buddyDays(f, ctx.buddies ?? [], month).length; break;
    case "checkin_days": value = new Set(counted.filter((v) => v.day.startsWith(month)).map((v) => v.day)).size; break;
    case "gym_visits": value = counted.filter((v) => v.gymId === q.gym_id && v.day.startsWith(month)).length; break;
    case "week_days": {
      const d = trainingDays(f), mon = startOfWeek(today);
      value = [0, 1, 2, 3, 4, 5, 6].filter((i) => addDays(mon, i) <= today && d.has(addDays(mon, i))).length;
      break;
    }
    case "retest_up": value = retestUps(f.tests ?? []).length; break;
  }
  const target = q.metric === "partner_gyms" ? ctx.partnerGyms.length : q.target;
  const claimed = f.claims.some((c) => c.questId === q.id && c.period === periodOf(q.period, today));
  return { value: Math.min(value, target), target, done: target > 0 && value >= target && !broken, broken, claimed, note };
}

// ---------------------------------------------------------------- checking in
/** the second of two check-ins needs the person to have moved faster than MAX_SPEED → a note for the admin */
export function travelFlag(prev: { gym: LatLng & { name: string }; at: number }, next: { gym: LatLng & { name: string }; at: number }) {
  const m = metres(prev.gym, next.gym);
  const h = Math.max((next.at - prev.at) / 3_600_000, 1 / 3600);
  if (m / 1000 / h <= MAX_SPEED) return null;
  return `${prev.gym.name} → ${next.gym.name} ${(m / 1000).toFixed(1)} กม. ใน ${Math.max(1, Math.round(h * 60))} นาที`;
}
/** what a new check-in is stored as */
export function visitStatus(o: { method: "qr" | "gps"; flag: string | null; trainedToday: boolean }): VisitStatus {
  return o.flag ? "flagged" : o.method === "gps" && !o.trainedToday ? "pending" : "ok";
}
/** where the phone says it is, against the gym's pin */
export function gpsCheck(pos: LatLng & { accuracy: number }, gym: LatLng) {
  const d = Math.round(metres(pos, gym));
  if (!Number.isFinite(pos.accuracy) || pos.accuracy > MAX_ACCURACY_M) return { ok: false as const, distance: d, error: "ตำแหน่งจากมือถือยังไม่แม่นพอ เปิด GPS หรือออกไปที่โล่งแล้วลองอีกครั้ง" };
  if (d > VISIT_RADIUS_M) return { ok: false as const, distance: d, error: `ตอนนี้อยู่ห่างยิมประมาณ ${d >= 1000 ? `${(d / 1000).toFixed(1)} กม.` : `${d} ม.`} ต้องอยู่ในรัศมี ${VISIT_RADIUS_M} ม.` };
  return { ok: true as const, distance: d };
}

// ---------------------------------------------------------------- codes
export function newRewardCode(random: (n: number) => number) {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[random(CODE_ALPHABET.length)];
  return s;
}
/** a reward code as staff type or scan it (6 characters; a full link works too) */
export function cleanRewardCode(raw: string) {
  const s = raw.trim().toUpperCase().replace(/^.*[/=]/, "").replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{6}$/.test(s) ? s : null;
}
export const newFriendCode = newRewardCode;
export const cleanFriendCode = cleanRewardCode;

export function checkNickname(raw: string): string | null {
  const n = raw.trim().replace(/\s+/g, " ");
  if (n.length < 2 || n.length > 20) return "ชื่อเล่นบนกระดาน 2–20 ตัวอักษร";
  if (/\d{6,}|@|https?:/i.test(n)) return "ชื่อเล่นไม่ใส่เบอร์โทร อีเมล หรือลิงก์";
  return null;
}

// ---------------------------------------------------------------- boards
/** the monthly board: only players who joined it, by nickname */
export function leaderboard(players: { clientId: string; nickname: string }[], facts: Map<string, Facts>, today: string, top = 20) {
  return players
    .map((p) => {
      const x = xpOf(facts.get(p.clientId) ?? noFacts(), today);
      return { clientId: p.clientId, nickname: p.nickname, month: x.month, level: levelInfo(x.total) };
    })
    .filter((r) => r.month > 0)
    .sort((a, b) => b.month - a.month || a.nickname.localeCompare(b.nickname))
    .slice(0, top);
}
/** a gym's board: earlier days only — how many came yesterday and in the last 7 days, regulars who opted in */
export function gymBoard(visits: { clientId: string; day: string }[], boardNick: Map<string, string>, today: string) {
  const past = visits.filter((v) => v.day < today);
  const uniq = (xs: { clientId: string; day: string }[]) => new Set(xs.map((v) => `${v.clientId}|${v.day}`)).size;
  const yesterday = new Set(past.filter((v) => v.day === addDays(today, -1)).map((v) => v.clientId)).size;
  const week = uniq(past.filter((v) => v.day >= addDays(today, -7)));
  const month = today.slice(0, 7);
  const byClient = new Map<string, Set<string>>();
  past.filter((v) => v.day.startsWith(month)).forEach((v) => byClient.set(v.clientId, (byClient.get(v.clientId) ?? new Set()).add(v.day)));
  const regulars = [...byClient.entries()]
    .filter(([c]) => boardNick.has(c))
    .map(([c, d]) => ({ nickname: boardNick.get(c)!, n: d.size }))
    .sort((a, b) => b.n - a.n || a.nickname.localeCompare(b.nickname))
    .slice(0, 5);
  return { yesterday, week, regulars };
}
