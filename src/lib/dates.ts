// วันที่ในระบบเก็บเป็นสตริง "YYYY-MM-DD" (คอลัมน์ date) เพื่อไม่ให้ timezone ทำวันเลื่อน
// "วันนี้" คำนวณตาม APP_TIMEZONE (ค่าเริ่มต้น Asia/Bangkok) ไม่ใช่เวลาของเซิร์ฟเวอร์
import type { PlanPeriod } from "@/types/db";

const DEFAULT_TZ = "Asia/Bangkok";
const tz = () => (typeof process !== "undefined" && process.env.APP_TIMEZONE) || DEFAULT_TZ;

export function todayISO(timeZone = tz()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function isISODate(value: string | null | undefined): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUTC(value).getTime());
}

function toUTC(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
const fromUTC = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}

export function addMonths(iso: string, months: number): string {
  const d = toUTC(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return fromUTC(d);
}

export function daysBetween(start: string, end: string): number {
  return Math.round((toUTC(end).getTime() - toUTC(start).getTime()) / 86_400_000);
}

export function dateRange(start: string, end: string): string[] {
  const n = daysBetween(start, end);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(start, i));
}

/** จันทร์ของสัปดาห์ที่มีวันนั้น */
export function startOfWeek(iso: string): string {
  const dow = toUTC(iso).getUTCDay(); // 0 = อาทิตย์
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function weekDates(iso: string): string[] {
  return dateRange(startOfWeek(iso), addDays(startOfWeek(iso), 6));
}

/** วันสุดท้ายของโปรแกรมตามรอบ: daily = วันเดียว, weekly = 7 วัน, monthly = 1 เดือนปฏิทิน */
export function periodEndDate(start: string, period: PlanPeriod): string {
  if (period === "daily") return start;
  if (period === "weekly") return addDays(start, 6);
  return addDays(addMonths(start, 1), -1);
}

type DateStyle = "short" | "long" | "full" | "weekday" | "weekdayShort" | "dayMonth";
const formatters: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  short: { day: "numeric", month: "short", year: "2-digit" },
  long: { weekday: "long", day: "numeric", month: "long" },
  full: { day: "numeric", month: "long", year: "numeric" },
  weekday: { weekday: "long" },
  weekdayShort: { weekday: "narrow" },
  dayMonth: { day: "numeric", month: "short" },
};

/** แสดงวันที่แบบไทย (พ.ศ.) */
export function formatThaiDate(iso: string, style: DateStyle = "dayMonth"): string {
  return new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", ...formatters[style] }).format(toUTC(iso));
}

export function formatTime(timestamp: string): string {
  return new Intl.DateTimeFormat("th-TH", { timeZone: tz(), hour: "2-digit", minute: "2-digit" }).format(new Date(timestamp));
}

export function formatDateTime(timestamp: string): string {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: tz(),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

/** แปลง timestamp → วันที่ (YYYY-MM-DD) ตามเขตเวลาแอป */
export function toLocalISODate(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz(), year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(timestamp),
  );
}
