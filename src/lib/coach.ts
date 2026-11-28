// Trainer profiles: the application's documents, the public coach page and the changes the admin approves.
// Pure rules shared by the browser (checking a file before upload) and the server (checking what was sent).
import { BANK_LABEL } from "@/lib/banks";
import { MAX_PRICE_FILES } from "@/lib/pricing";

// ---------------------------------------------------------------- files: pictures or PDF only, kept small
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
export const PDF_MAX = 5 * 1024 * 1024;
/** before the browser shrinks it (the bucket keeps 10 MB as its ceiling) */
export const IMAGE_MAX = 15 * 1024 * 1024;
export const MAX_CERTS = 10;
export const MAX_SPECIALTIES = 8;

export type DocAllow = "image" | "imageOrPdf";
const isPdfFile = (f: { type?: string; name?: string }) => f.type === "application/pdf" || /\.pdf$/i.test(f.name ?? "");
const isImageFile = (f: { type?: string; name?: string }) => IMAGE_TYPES.includes(f.type ?? "") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name ?? "");

/** null when the file is fine; otherwise what to tell the trainer */
export function checkDoc(f: { type?: string; size: number; name?: string }, allow: DocAllow): string | null {
  if (isPdfFile(f)) {
    if (allow === "image") return "ช่องนี้รับเฉพาะรูปภาพ";
    return f.size > PDF_MAX ? "PDF ต้องไม่เกิน 5 MB" : null;
  }
  if (!isImageFile(f)) return allow === "image" ? "ช่องนี้รับเฉพาะรูปภาพ" : "รับเฉพาะรูปภาพหรือ PDF";
  return f.size > IMAGE_MAX ? "รูปใหญ่เกิน 15 MB" : null;
}

/** a file in the trainer's own kyc-docs folder: "{trainer_id}/{plain file name}" (the database checks the same) */
export function ownPath(owner: string, p: unknown): p is string {
  return typeof p === "string" && p.length <= 200 && p.startsWith(`${owner}/`) && /^[A-Za-z0-9._-]+$/.test(p.slice(owner.length + 1)) && !p.includes("..");
}

// ---------------------------------------------------------------- certificates
export interface CertFile { name: string; path: string }
/** on the page: verified once the admin saw its file; path stays private (kyc-docs) */
export interface CoachCert { name: string; verified: boolean; path?: string }
/** in a change request: a new file, or none to keep the one already checked */
export interface CertChange { name: string; path?: string }

const cleanName = (s: unknown, max: number) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** the application's certificate list as sent by the form (JSON); null when something is off */
/** proof for a price request (README 6.30): [{name, path}] in the trainer's own folder, up to 5; none is fine with a link */
export function parsePriceFiles(owner: string, raw: unknown): CertFile[] | string {
  let v: unknown;
  try {
    v = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
  } catch {
    return "ไฟล์หลักฐานไม่ถูกต้อง";
  }
  if (!Array.isArray(v)) return "ไฟล์หลักฐานไม่ถูกต้อง";
  if (v.length > MAX_PRICE_FILES) return `แนบได้ไม่เกิน ${MAX_PRICE_FILES} ไฟล์`;
  const out: CertFile[] = [];
  for (const [i, f] of v.entries()) {
    const path = (f as { path?: unknown } | null)?.path;
    if (!ownPath(owner, path)) return "ไฟล์หลักฐานไม่ถูกต้อง แนบใหม่อีกครั้ง";
    const name = String((f as { name?: unknown }).name ?? "").trim().slice(0, 120);
    out.push({ name: name.length >= 2 ? name : `หลักฐาน ${i + 1}`, path });
  }
  return out;
}

export function parseCertFiles(owner: string, raw: unknown): CertFile[] | string {
  let v: unknown;
  try {
    v = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
  } catch {
    return "ข้อมูลใบรับรองไม่ถูกต้อง";
  }
  if (!Array.isArray(v) || v.length === 0) return "เพิ่มใบรับรองอย่างน้อย 1 ใบ พร้อมไฟล์";
  if (v.length > MAX_CERTS) return `ใบรับรองได้ไม่เกิน ${MAX_CERTS} ใบ`;
  const out: CertFile[] = [];
  for (const c of v) {
    const name = cleanName((c as CertFile)?.name, 120);
    if (name.length < 2) return "ใส่ชื่อใบรับรองให้ครบทุกใบ";
    if (!ownPath(owner, (c as CertFile)?.path)) return "แนบไฟล์ใบรับรองให้ครบทุกใบ (รูปหรือ PDF)";
    out.push({ name, path: (c as CertFile).path });
  }
  return out;
}

/** a change request's certificate list: each keeps its checked file unless a new one is attached */
export function parseCertChanges(owner: string, raw: unknown, current: CoachCert[]): CertChange[] | string {
  let v: unknown;
  try {
    v = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
  } catch {
    return "ข้อมูลใบรับรองไม่ถูกต้อง";
  }
  if (!Array.isArray(v)) return "ข้อมูลใบรับรองไม่ถูกต้อง";
  if (v.length > MAX_CERTS) return `ใบรับรองได้ไม่เกิน ${MAX_CERTS} ใบ`;
  const out: CertChange[] = [];
  for (const c of v) {
    const name = cleanName((c as CertChange)?.name, 120);
    if (name.length < 2) return "ใส่ชื่อใบรับรองให้ครบทุกใบ";
    const p = (c as CertChange)?.path;
    if (p != null && p !== "" && !ownPath(owner, p)) return "ไฟล์ใบรับรองไม่ถูกต้อง";
    // a certificate already on the page may stay as it is; a new (or renamed) one needs its file
    if (!p && !current.some((x) => x.name === name)) return `แนบไฟล์ของ "${name}" (ใบใหม่ต้องมีไฟล์)`;
    out.push(p ? { name, path: p } : { name });
  }
  return out;
}

/** the page's certificates after the admin approves a change: new files are checked now, kept ones keep their mark */
export function mergeCerts(current: CoachCert[], next: CertChange[]): CoachCert[] {
  return next.map((c) => {
    if (c.path) return { name: c.name, path: c.path, verified: true };
    const old = current.find((x) => x.name === c.name);
    return { name: c.name, path: old?.path, verified: !!old?.verified };
  });
}

/** files no longer used by the page after a change (removed from private storage) */
export function droppedCertFiles(current: CoachCert[], next: CoachCert[]): string[] {
  const keep = new Set(next.map((c) => c.path).filter(Boolean));
  return current.map((c) => c.path).filter((p): p is string => !!p && !keep.has(p));
}

// ---------------------------------------------------------------- the page and changes to it
export interface CoachPage {
  name: string;
  photo_path: string | null;
  headline: string | null;
  about: string | null;
  experience_years: number | null;
  specialties: string[];
  certs: CoachCert[];
  social_url: string | null;
}
export interface ProfileChanges {
  name?: string;
  photo_path?: string;
  headline?: string | null;
  about?: string | null;
  experience_years?: number;
  specialties?: string[];
  social_url?: string | null;
  certs?: CertChange[];
}

/** "ลดไขมัน, เพาะกาย" → ["ลดไขมัน", "เพาะกาย"] (unique, 8 at most) */
export function splitList(s: string | null | undefined, max = MAX_SPECIALTIES): string[] {
  return [...new Set((s ?? "").split(/[,\n،、]/).map((x) => x.trim().replace(/\s+/g, " ").slice(0, 60)).filter(Boolean))].slice(0, max);
}

const URL_RE = /^https?:\/\/\S+$/i;
/**
 * What the trainer asked to change, compared with the page as it is now: only what differs is kept.
 * Returns an error message when something can't be accepted.
 */
export function profileChanges(owner: string, now: CoachPage, input: Record<string, unknown>): ProfileChanges | string {
  const out: ProfileChanges = {};
  const name = cleanName(input.name, 80);
  if (name.length < 2) return "ใส่ชื่อที่แสดงอย่างน้อย 2 ตัวอักษร";
  if (name !== now.name) out.name = name;
  const photo = input.photo_path;
  if (photo != null && photo !== "") {
    if (!ownPath(owner, photo)) return "รูปโปรไฟล์ไม่ถูกต้อง";
    out.photo_path = photo;
  }
  const headline = cleanName(input.headline, 120) || null;
  if (headline !== (now.headline ?? null)) out.headline = headline;
  const about = typeof input.about === "string" ? input.about.trim().slice(0, 1000) || null : null;
  if (about !== (now.about ?? null)) out.about = about;
  const yRaw = String(input.experience_years ?? "").trim();
  const years = Number(yRaw);
  if (!/^\d{1,2}$/.test(yRaw) || years > 60) return "ประสบการณ์ 0–60 ปี";
  if (years !== now.experience_years) out.experience_years = years;
  const specialties = splitList(typeof input.specialties === "string" ? input.specialties : "");
  if (specialties.join("|") !== now.specialties.join("|")) out.specialties = specialties;
  const url = typeof input.social_url === "string" ? input.social_url.trim() : "";
  if (url && (!URL_RE.test(url) || url.length > 300)) return "ลิงก์ต้องขึ้นต้นด้วย https://";
  if ((url || null) !== (now.social_url ?? null)) out.social_url = url || null;
  if (input.certs !== undefined) {
    const certs = parseCertChanges(owner, input.certs, now.certs);
    if (typeof certs === "string") return certs;
    const same = certs.length === now.certs.length && certs.every((c, i) => !c.path && c.name === now.certs[i].name);
    if (!same) out.certs = certs;
  }
  return out;
}

export const hasChanges = (c: ProfileChanges) => Object.keys(c).length > 0;

/** the page after an approved change */
export function applyChanges(now: CoachPage, c: ProfileChanges, photoPath?: string | null): CoachPage {
  return {
    name: c.name ?? now.name,
    photo_path: c.photo_path ? photoPath ?? now.photo_path : now.photo_path,
    headline: c.headline !== undefined ? c.headline : now.headline,
    about: c.about !== undefined ? c.about : now.about,
    experience_years: c.experience_years ?? now.experience_years,
    specialties: c.specialties ?? now.specialties,
    social_url: c.social_url !== undefined ? c.social_url : now.social_url,
    certs: c.certs ? mergeCerts(now.certs, c.certs) : now.certs,
  };
}

/** one line per change, for the admin and for the trainer's own history */
export function describeChanges(now: CoachPage, c: ProfileChanges): string[] {
  const lines: string[] = [];
  const show = (v: string | null | undefined) => (v ? `"${v.length > 80 ? `${v.slice(0, 80)}…` : v}"` : "(ว่าง)");
  if (c.name !== undefined) lines.push(`ชื่อ: ${show(now.name)} → ${show(c.name)}`);
  if (c.photo_path) lines.push("รูปโปรไฟล์: รูปใหม่");
  if (c.headline !== undefined) lines.push(`ข้อความแนะนำตัว: ${show(now.headline)} → ${show(c.headline)}`);
  if (c.about !== undefined) lines.push(`เกี่ยวกับฉัน: ${show(c.about)}`);
  if (c.experience_years !== undefined) lines.push(`ประสบการณ์: ${now.experience_years ?? "-"} → ${c.experience_years} ปี`);
  if (c.specialties) lines.push(`ความเชี่ยวชาญ: ${c.specialties.join(", ") || "(ว่าง)"}`);
  if (c.social_url !== undefined) lines.push(`ลิงก์: ${show(c.social_url)}`);
  if (c.certs) {
    const added = c.certs.filter((x) => x.path).map((x) => x.name);
    const removed = now.certs.filter((x) => !c.certs!.some((y) => y.name === x.name)).map((x) => x.name);
    if (added.length) lines.push(`ใบรับรองใหม่/ไฟล์ใหม่: ${added.join(", ")}`);
    if (removed.length) lines.push(`เอาใบรับรองออก: ${removed.join(", ")}`);
  }
  return lines;
}

export const bankLine = (b: { bank_code: string; account_last4: string; holder_name: string }) =>
  `${BANK_LABEL[b.bank_code] ?? b.bank_code} •••• ${b.account_last4} · ${b.holder_name}`;

/** what may go on the public page: never a private file path */
export function publicCerts(certs: CoachCert[]): { name: string; verified: boolean }[] {
  return certs.map((c) => ({ name: c.name, verified: !!c.verified }));
}

/** the page from the application, when the admin approves the trainer (files the admin saw count as checked) */
export function pageFromApplication(a: {
  name: string; certification: string; cert_files: CertFile[] | null; experience_years: number; specialties: string | null; about: string | null; social_url: string | null;
}): Omit<CoachPage, "photo_path"> {
  const files = a.cert_files ?? [];
  return {
    name: a.name,
    headline: null,
    about: a.about,
    experience_years: a.experience_years,
    specialties: splitList(a.specialties),
    certs: files.length ? files.map((f) => ({ name: f.name, path: f.path, verified: true })) : splitList(a.certification, MAX_CERTS).map((n) => ({ name: n.slice(0, 120), verified: false })),
    social_url: a.social_url,
  };
}
