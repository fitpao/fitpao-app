/**
 * เฟส 4 Wellness (README 6.46): kinds of provider, open times, fees and the checks on what the team types.
 * Pure: tests in wellness.test.ts. The database decides for real (book_wellness, wellness_listable).
 */
import { addDays } from "@/lib/dates";
import { atBangkok, bangkok } from "@/lib/onsite";

export type WKind = "physio" | "diet" | "massage" | "yoga";
export const W_KINDS: WKind[] = ["physio", "diet", "massage", "yoga"];
export type Venue = "clinic" | "studio" | "shop" | "home" | "online";
export const VENUES: Venue[] = ["clinic", "studio", "shop", "home", "online"];
export const VENUE: Record<Venue, string> = { clinic: "ที่คลินิก", studio: "ที่สตูดิโอ", shop: "ที่ร้าน", home: "ไปหาที่บ้าน", online: "ออนไลน์ (วิดีโอคอล)" };
export interface KindInfo { label: string; who: string; licence: string; licenceRequired: boolean; health: boolean; fee: number; blurb: string; switchKey: `wellness_${WKind}` }
export const KIND: Record<WKind, KindInfo> = {
  physio: { label: "กายภาพบำบัด", who: "นักกายภาพบำบัด", licence: "ใบอนุญาตประกอบวิชาชีพกายภาพบำบัด", licenceRequired: true, health: true, fee: 10, blurb: "ปวดหลัง ปวดเข่า บาดเจ็บจากการฝึก ฟื้นฟูหลังผ่าตัด", switchKey: "wellness_physio" },
  diet: { label: "โภชนาการ", who: "นักกำหนดอาหาร", licence: "ใบอนุญาตประกอบโรคศิลปะ สาขาการกำหนดอาหาร", licenceRequired: true, health: true, fee: 10, blurb: "วางแผนอาหารเฉพาะโรค ลดไขมัน เพิ่มกล้าม แพ้อาหาร", switchKey: "wellness_diet" },
  massage: { label: "นวดและฟื้นฟู", who: "นักนวด / สปา", licence: "หนังสือรับรองผู้ให้บริการในสถานประกอบการเพื่อสุขภาพ", licenceRequired: true, health: false, fee: 15, blurb: "นวดกีฬา นวดคลายกล้ามเนื้อหลังฝึก", switchKey: "wellness_massage" },
  yoga: { label: "โยคะ / พิลาทิส", who: "ครูโยคะ / พิลาทิส", licence: "ใบรับรองครู (เช่น RYT 200, Pilates)", licenceRequired: false, health: false, fee: 15, blurb: "ยืดหยุ่น แกนกลางลำตัว คลายเครียด เรียนตัวต่อตัว", switchKey: "wellness_yoga" },
};
export const isKind = (k: unknown): k is WKind => typeof k === "string" && (W_KINDS as string[]).includes(k);
/** where each kind may work (massage: only at a licensed shop, never at home — a health establishment rule) */
export const KIND_VENUES: Record<WKind, Venue[]> = { physio: ["clinic", "home"], diet: ["clinic", "online"], massage: ["shop"], yoga: ["studio", "online"] };

/** what a trainer asks the provider to look at, and what comes back (README 6.46: ส่งต่อ) */
export const ANSWER: Record<"ok" | "limits" | "rest", string> = { ok: "ฝึกต่อได้ตามปกติ", limits: "ฝึกได้ มีข้อห้าม", rest: "พักการฝึกก่อน" };
export const REF_STATUS: Record<string, string> = { asked: "รอลูกค้ายินยอม", sent: "ส่งแล้ว รอผู้ให้บริการ", declined: "ลูกค้าไม่ยินยอม", answered: "ตอบกลับแล้ว", closed: "ปิดแล้ว" };
export function readReferral(f: (k: string) => string | null): { r?: { reason: string; share_health: boolean }; error?: string } {
  const reason = (f("reason") ?? "").trim();
  if (reason.length < 5 || reason.length > 500) return { error: "เล่าเหตุผลที่ส่งต่อ 5–500 ตัวอักษร (เช่น อาการที่เห็นตอนฝึก)" };
  return { r: { reason, share_health: f("share_health") === "on" } };
}
export function readAnswer(f: (k: string) => string | null): { a?: { status: "ok" | "limits" | "rest"; note: string; until: string | null }; error?: string } {
  const status = f("answer");
  const note = (f("note") ?? "").trim();
  const until = (f("until") ?? "").trim();
  if (status !== "ok" && status !== "limits" && status !== "rest") return { error: "เลือกผลว่าฝึกต่อได้แค่ไหน" };
  if (status !== "ok" && note.length < 5) return { error: "บอกข้อห้ามหรือสิ่งที่ต้องระวังให้เทรนเนอร์ (อย่างน้อย 5 ตัวอักษร)" };
  if (note.length > 1000) return { error: "ข้อความยาวเกิน 1,000 ตัวอักษร" };
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: "วันที่ไม่ถูกต้อง" };
  return { a: { status, note, until: until || null } };
}
export const STATUS_TH: Record<string, string> = { booked: "นัดไว้", done: "เสร็จแล้ว", canceled: "ยกเลิก", late_cancel: "ยกเลิกกระชั้น", no_show: "ไม่มาตามนัด" };
export const CANCEL_FREE_H = 12;
export const WINDOW_DAYS = 21;

export interface ProviderLike { kind: WKind; status: string; licence_no: string | null; licence_verified_at: string | null; licence_expires: string | null }
/** the licence is checked and not past its date; yoga may have none */
export function licenceOk(p: ProviderLike, today: string) {
  if (p.kind === "yoga" && !p.licence_no) return true;
  return !!p.licence_verified_at && (!p.licence_expires || p.licence_expires >= today);
}
export const listableNow = (p: ProviderLike, on: (k: WKind) => boolean, today: string) => on(p.kind) && p.status === "active" && licenceOk(p, today);

export interface Hours { dow: number; start_min: number; end_min: number }
/** open start times for a service: every 30 minutes inside the hours, an hour ahead, not overlapping booked times */
export function openStarts(hours: Hours[], minutes: number, booked: { starts_at: string; minutes: number }[], now: number, days = 14): number[] {
  const out: number[] = [];
  const first = bangkok(now).date;
  const taken = booked.map((b) => [Date.parse(b.starts_at), Date.parse(b.starts_at) + b.minutes * 60_000] as const);
  for (let i = 0; i < days; i++) {
    const date = addDays(first, i);
    const dow = bangkok(atBangkok(date, 12 * 60)).dow;
    for (const h of hours.filter((x) => x.dow === dow)) {
      for (let m = Math.ceil(h.start_min / 30) * 30; m + minutes <= h.end_min; m += 30) {
        const t = atBangkok(date, m);
        if (t < now + 60 * 60_000) continue;
        const end = t + minutes * 60_000;
        if (taken.some(([a, b]) => t < b && a < end)) continue;
        out.push(t);
      }
    }
  }
  return out.sort((a, b) => a - b);
}

export const feeOf = (b: { price_satang: number; fee_pct: number }) => Math.round((b.price_satang * b.fee_pct) / 100);
/** what ฟิตเป้า bills for bookings that took place */
export function feeTotal(rows: { status: string; price_satang: number; fee_pct: number }[]) {
  const done = rows.filter((r) => r.status === "done");
  return { count: done.length, sales: done.reduce((n, r) => n + r.price_satang, 0), fee: done.reduce((n, r) => n + feeOf(r), 0) };
}
/** the client cancels: free 12 h or more before; later it's marked late (the provider kept the time) */
export const cancelStatus = (startsAt: string, now: number, byClient: boolean) => (byClient && Date.parse(startsAt) - now < CANCEL_FREE_H * 3600_000 ? "late_cancel" : "canceled");

const hm = (t: string) => (/^([01]\d|2[0-3]):([0-5]\d)$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
export const minText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export interface ProviderForm { kind: WKind; name: string; headline: string; about: string; area: string; address: string; maps_url: string | null; venues: Venue[]; licence_no: string; licence_expires: string | null; fee_pct: number; status: "draft" | "active" | "hidden" }
/** what the team typed for a provider → checked values, or what to fix */
export function readProvider(f: (k: string) => string | null, all: (k: string) => string[]): { p?: ProviderForm; error?: string } {
  const kind = f("kind");
  const name = (f("name") ?? "").trim();
  const venues = all("venues").filter((v): v is Venue => (VENUES as string[]).includes(v));
  const fee = Number(f("fee_pct"));
  const exp = (f("licence_expires") ?? "").trim();
  const maps = (f("maps_url") ?? "").trim();
  const status = f("status") ?? "draft";
  if (!isKind(kind)) return { error: "เลือกประเภท" };
  if (!name || name.length > 80) return { error: "ใส่ชื่อ (ไม่เกิน 80 ตัวอักษร)" };
  if (!venues.length) return { error: "เลือกสถานที่ให้บริการอย่างน้อย 1 แบบ" };
  const wrong = venues.find((v) => !KIND_VENUES[kind].includes(v));
  if (wrong) return { error: `${KIND[kind].label} ให้บริการ${VENUE[wrong]}ไม่ได้ (ได้เฉพาะ ${KIND_VENUES[kind].map((v) => VENUE[v]).join(", ")})` };
  if (!Number.isInteger(fee) || fee < 0 || fee > 50) return { error: "ค่าธรรมเนียม 0–50%" };
  if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) return { error: "วันหมดอายุใบอนุญาตไม่ถูกต้อง" };
  if (maps && !/^https:\/\/\S{5,290}$/.test(maps)) return { error: "ลิงก์แผนที่ต้องขึ้นต้นด้วย https://" };
  if (!["draft", "active", "hidden"].includes(status)) return { error: "สถานะไม่ถูกต้อง" };
  const text = (k: string, max: number) => (f(k) ?? "").trim().slice(0, max);
  return { p: { kind, name, headline: text("headline", 120), about: text("about", 1000), area: text("area", 60), address: text("address", 200), maps_url: maps || null, venues, licence_no: text("licence_no", 60), licence_expires: exp || null, fee_pct: fee, status: status as ProviderForm["status"] } };
}
export function readService(f: (k: string) => string | null): { s?: { name: string; minutes: number; price_satang: number }; error?: string } {
  const name = (f("name") ?? "").trim();
  const minutes = Number(f("minutes"));
  const baht = Number(String(f("price") ?? "").replace(/,/g, ""));
  if (!name || name.length > 80) return { error: "ใส่ชื่อบริการ" };
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 240 || minutes % 15) return { error: "เวลา 15–240 นาที ทีละ 15 นาที" };
  if (f("price") === "" || !Number.isFinite(baht) || baht < 0 || baht > 100000) return { error: "ราคาไม่ถูกต้อง" };
  return { s: { name, minutes, price_satang: Math.round(baht * 100) } };
}
export function readHours(f: (k: string) => string | null): { h?: Hours; error?: string } {
  const dow = Number(f("dow"));
  const a = hm(f("start") ?? ""), b = hm(f("end") ?? "");
  if (!Number.isInteger(dow) || dow < 1 || dow > 7) return { error: "เลือกวัน" };
  if (a == null || b == null || b - a < 30) return { error: "เวลาเปิด–ปิดไม่ถูกต้อง (อย่างน้อย 30 นาที)" };
  return { h: { dow, start_min: a, end_min: b } };
}

// ---------------------------------------------------------------- billing (README 6.47)
export type InvoiceStatus = "issued" | "paid" | "void";
export const INVOICE_STATUS: Record<InvoiceStatus, string> = { issued: "รอชำระ", paid: "ชำระแล้ว", void: "ยกเลิก" };
export const DUE_DAYS = 15;
/** the month an admin bills by default: the one before today's (Bangkok), as YYYY-MM */
export const prevMonth = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
/** the last day of a YYYY-MM month */
export const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
/** an unpaid invoice past its due date */
export const overdue = (i: { status: string; due_on: string }, today: string) => i.status === "issued" && i.due_on < today;
const TH_MONTH = ["", "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
/** "พฤศจิกายน 2569" */
export const monthTh = (ym: string) => `${TH_MONTH[Number(ym.slice(5, 7))]} ${Number(ym.slice(0, 4)) + 543}`;
