/**
 * นัดเทรนที่ยิม for the client, made simple and fun (README 6.44): a countdown to the next session, this week at a
 * glance, a streak and badges for sessions trained, a get-ready list, and a calendar file for each session.
 * Pure: the page and the calendar route use it; tests in my-sessions.test.ts.
 */
import { addDays } from "@/lib/dates";

type S = { starts_at: string; status: string; checked_in_at?: string | null };
/** Bangkok date of a timestamp (no daylight saving) */
export const bkkDate = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
/** Monday of the week of a date */
export function mondayOf(date: string) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}
/** trained: done, or checked in and going on now */
export const trained = (s: S) => s.status === "done" || (s.status === "booked" && !!s.checked_in_at);

/** "อีก 2 ชม. 15 นาที", "อีก 3 วัน", "ถึงเวลาแล้ว" */
export function countdown(mins: number): string {
  if (mins <= 0) return "ถึงเวลาแล้ว";
  if (mins < 60) return `อีก ${mins} นาที`;
  if (mins < 24 * 60) {
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `อีก ${h} ชม. ${m} นาที` : `อีก ${h} ชม.`;
  }
  return `อีก ${Math.floor(mins / (24 * 60))} วัน`;
}

export type GymDay = "done" | "booked" | "missed" | "free";
/** Monday to Sunday of this week: trained, booked, missed (didn't come, or booked and passed untrained) or free */
export function gymWeek(sessions: S[], today: string): { date: string; state: GymDay }[] {
  const mon = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(mon, i);
    const day = sessions.filter((s) => bkkDate(s.starts_at) === date);
    const state: GymDay = day.some(trained) ? "done"
      : day.some((s) => s.status === "no_show_client") ? "missed"
      : day.some((s) => s.status === "booked") ? (date < today ? "missed" : "booked")
      : "free";
    return { date, state };
  });
}

export const BADGES: [at: number, name: string][] = [[1, "ก้าวแรก"], [5, "เริ่มติดแล้ว"], [10, "ขาประจำ"], [20, "สายเหล็ก"], [30, "ตัวจริง"], [50, "ระดับตำนาน"], [100, "ร้อยครั้งไม่ถอย"]];
export interface GymStats { total: number; month: number; streak: number; badge: string | null; next: { at: number; name: string; left: number } | null }
/** sessions trained in all and this month, and weeks in a row with one or more (this week not over doesn't break it) */
export function gymStats(sessions: S[], today: string): GymStats {
  const done = sessions.filter(trained);
  const total = done.length;
  const month = done.filter((s) => bkkDate(s.starts_at).slice(0, 7) === today.slice(0, 7)).length;
  const weeks = new Set(done.map((s) => mondayOf(bkkDate(s.starts_at))));
  let w = mondayOf(today);
  if (!weeks.has(w)) w = addDays(w, -7);
  let streak = 0;
  while (weeks.has(w)) { streak++; w = addDays(w, -7); }
  const got = BADGES.filter(([at]) => at <= total);
  const nx = BADGES.find(([at]) => at > total);
  return { total, month, streak, badge: got.length ? got[got.length - 1][1] : null, next: nx ? { at: nx[0], name: nx[1], left: nx[0] - total } : null };
}


/** the gym's own map link when it has one, else a Google Maps search by name and area */
export function mapsUrl(g: { name: string; area?: string | null; maps_url?: string | null }) {
  if (g.maps_url && /^https:\/\//.test(g.maps_url)) return g.maps_url;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${g.name} ${g.area ?? ""}`.trim())}`;
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => `\\${m}`).replace(/\r?\n/g, "\\n");
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** one session as a calendar file: an hour long, a reminder 2 hours before */
export function sessionIcs(id: string, startIso: string, trainer: string, where: string, nowIso = new Date().toISOString()): string {
  const end = new Date(Date.parse(startIso) + 60 * 60_000).toISOString();
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//fitpao//sessions//TH", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${id}@fitpao`, `DTSTAMP:${icsTime(nowIso)}`, `DTSTART:${icsTime(startIso)}`, `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsText(`เทรนกับ${trainer}`)}`, `LOCATION:${icsText(where)}`, `DESCRIPTION:${icsText("นัดจากแอปฟิตเป้า · ถึงยิมแล้วสแกน QR ของเทรนเนอร์เพื่อเช็คอิน")}`,
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`อีก 2 ชม. เทรนกับ${trainer}`)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n") + "\r\n";
}
