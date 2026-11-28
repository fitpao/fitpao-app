// What trainers and gyms change on their pages themselves, live at once (README 6.43). These words go up without
// review, so they may not carry a way to deal outside the app (phone, LINE, e-mail, links): clients book and pay here.

/** phone numbers, LINE, WhatsApp, e-mail, links or @handles */
export function contactIn(text: string) {
  const t = text.normalize("NFKC").replace(/[​-‍﻿]/g, "");
  return /(\+?66|0)[\s.-]?[689]\d([\s.-]?\d){7}/.test(t)
    || /(^|[^a-z])(line|id\s*line|wa\.me|whatsapp)(?![a-z])/i.test(t) || /(?<!ออน)ไลน์/.test(t)
    || /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t) || /(https?:\/\/|www\.|line\.me|\.com\b|\.co\b)/i.test(t) || /(^|\s)@[a-z0-9._-]{3,}/i.test(t);
}
const CONTACT = "ใส่เบอร์โทร ไลน์ อีเมล หรือลิงก์ไม่ได้ ลูกค้าจองและจ่ายในแอปเท่านั้น";

export interface CoachBasics { headline: string; about: string; years: number; specialties: string[] }
export function coachBasicsIssue(b: CoachBasics): string | null {
  if (b.headline.length > 120) return "คำโปรยยาวได้ไม่เกิน 120 ตัวอักษร";
  if (b.about.length > 1000) return "แนะนำตัวยาวได้ไม่เกิน 1,000 ตัวอักษร";
  if (!Number.isInteger(b.years) || b.years < 0 || b.years > 60) return "ประสบการณ์ 0–60 ปี";
  if (b.specialties.length > 8 || b.specialties.some((x) => x.length > 60)) return "ความเชี่ยวชาญไม่เกิน 8 อย่าง อย่างละไม่เกิน 60 ตัวอักษร";
  if ([b.headline, b.about, ...b.specialties].some(contactIn)) return CONTACT;
  return null;
}
export interface GymBasics { open_hours: string; amenities: string[]; about: string }
export function gymBasicsIssue(b: GymBasics): string | null {
  if (b.open_hours.length > 60) return "เวลาเปิดไม่เกิน 60 ตัวอักษร";
  if (b.amenities.length > 15 || b.amenities.some((a) => a.length > 40)) return "สิ่งอำนวยความสะดวกไม่เกิน 15 อย่าง อย่างละไม่เกิน 40 ตัวอักษร";
  if (b.about.length > 600) return "แนะนำยิมยาวได้ไม่เกิน 600 ตัวอักษร";
  if ([b.about, b.open_hours, ...b.amenities].some(contactIn)) return "ใส่เบอร์โทร ไลน์ อีเมล หรือลิงก์ไม่ได้ ลูกค้าซื้อบัตรในแอปเท่านั้น";
  return null;
}
/** a comma or new-line list, trimmed, no repeats */
export const splitList = (s: string) => [...new Set(s.split(/[,\n،、]/).map((x) => x.trim()).filter(Boolean))];
/** the changed fields, to log with the value before */
export function changed<T extends Record<string, unknown>>(before: T, after: T): (keyof T)[] {
  return (Object.keys(after) as (keyof T)[]).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}
/** a public picture's link (coach-photos, gym-photos) */
export const publicPic = (bucket: "coach-photos" | "gym-photos", path: string | null | undefined) =>
  path ? `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}` : null;
/** a staged picture the uploader may publish: their own folder, a plain name */
export const ownStaged = (owner: string, path: string) => path.length <= 200 && new RegExp(`^${owner}/[A-Za-z0-9._-]+$`).test(path) && !path.includes("..");
