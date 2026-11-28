/**
 * AI images (README 6.48): the rules shared by the server, the back office and the tests (safe to import anywhere;
 * no key, no network). The OpenAI call itself is in lib/openai-images.ts (server only).
 */

/** GPT Image models the back office offers. The first is the default when OPENAI_IMAGE_MODEL is not set. */
export const AI_MODELS = [
  { id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 Sunburst · แม่นยำ เหมาะกับแก้ภาพ" },
  { id: "gpt-image-2.5-flare", label: "GPT Image 2.5 Flare · เร็ว ใช้งานทั่วไป" },
  { id: "gpt-image-2", label: "GPT Image 2" },
  { id: "gpt-image-1.5", label: "GPT Image 1.5" },
] as const;
export const DEFAULT_MODEL = AI_MODELS[0].id;

export const AI_SIZES = [
  { id: "1024x1024", label: "จัตุรัส 1:1", w: 1024, h: 1024 },
  { id: "1536x1024", label: "แนวนอน 3:2 (แบนเนอร์)", w: 1536, h: 1024 },
  { id: "1024x1536", label: "แนวตั้ง 2:3 (โปสเตอร์)", w: 1024, h: 1536 },
  { id: "auto", label: "ให้โมเดลเลือก", w: 0, h: 0 },
] as const;
export type AiSize = (typeof AI_SIZES)[number]["id"];

export const AI_QUALITY = [
  { id: "low", label: "ร่าง (เร็ว ถูก)" },
  { id: "medium", label: "ปานกลาง" },
  { id: "high", label: "สูง (ช้ากว่า)" },
  { id: "auto", label: "อัตโนมัติ" },
] as const;
export type AiQuality = (typeof AI_QUALITY)[number]["id"];

export const AI_BACKGROUND = [
  { id: "auto", label: "อัตโนมัติ" },
  { id: "opaque", label: "มีพื้นหลัง" },
  { id: "transparent", label: "โปร่งใส (ไอคอน/สติกเกอร์)" },
] as const;
export type AiBackground = (typeof AI_BACKGROUND)[number]["id"];

export type AiStatus = "draft" | "approved" | "rejected" | "archived";
export const AI_STATUS: Record<AiStatus, { label: string; tone: "neutral" | "green" | "red" | "yellow" }> = {
  draft: { label: "รออนุมัติ", tone: "yellow" },
  approved: { label: "อนุมัติแล้ว", tone: "green" },
  rejected: { label: "ไม่ผ่าน", tone: "red" },
  archived: { label: "เก็บเข้ากรุ", tone: "neutral" },
};

/**
 * Brand presets put in front of the admin's words so every picture looks like ฟิตเป้า (soft 3D; 6.62 palette: purple, lime, white).
 * The admin can pick "none" and write everything.
 */
export const AI_STYLES = [
  { id: "icon3d", label: "ไอคอน 3D ฟิตเป้า", prompt: "Soft 3D clay-style icon in the FitPao brand style: electric purple #7047EB and deep purple #321574 with white, small energy-lime #C7F36B accents, natural colours for food, rounded friendly shapes, soft studio lighting on a light lavender background, gentle drop shadow, centered, no text, no letters." },
  { id: "banner", label: "แบนเนอร์โปรโมชั่น", prompt: "Clean promotional banner for a Thai fitness app called FitPao, deep purple #321574 to electric purple #7047EB with energy-lime #C7F36B accents, premium sport minimal, modern and energetic, lots of empty space on the left for a headline, no text, no letters, no logos." },
  { id: "photo", label: "ภาพถ่ายฟิตเนสสมจริง", prompt: "Realistic, natural-light photograph for a fitness coaching app, Thai or Southeast Asian people, healthy and positive, modern gym or home setting, no text, no watermarks, no brand logos." },
  { id: "food", label: "อาหารสุขภาพ", prompt: "Appetising top-down photo of a healthy Thai-friendly meal for a nutrition plan, natural light, clean background, no text." },
  { id: "none", label: "ไม่ใส่สไตล์ (เขียนเองทั้งหมด)", prompt: "" },
] as const;
export type AiStyle = (typeof AI_STYLES)[number]["id"];

/**
 * Places in the app that can show an approved picture. Each one has a fallback (the app looks the same as before
 * until a picture is put there), the shape it wants and where it shows.
 */
export const AI_SLOTS = [
  { slot: "home.service.online", label: "หน้าแรกลูกค้า · การ์ดเทรนออนไลน์", shape: "square", hint: "ไอคอนพื้นโปร่งใส 1:1" },
  { slot: "home.service.onsite", label: "หน้าแรกลูกค้า · การ์ดเทรนออนไซด์", shape: "square", hint: "ไอคอนพื้นโปร่งใส 1:1" },
  { slot: "home.service.find", label: "หน้าแรกลูกค้า · การ์ดหาเทรนเนอร์", shape: "square", hint: "ไอคอนพื้นโปร่งใส 1:1" },
  { slot: "home.service.wellness", label: "หน้าแรกลูกค้า · การ์ด Wellness", shape: "square", hint: "ไอคอนพื้นโปร่งใส 1:1" },
  { slot: "home.banner", label: "หน้าแรกลูกค้า · แบนเนอร์ใต้คำทักทาย", shape: "wide", hint: "แนวนอน 3:2 ไม่มีตัวหนังสือ" },
  { slot: "auth.hero", label: "หน้าเข้าสู่ระบบ/สมัคร · ภาพประกอบ", shape: "wide", hint: "แนวนอน 3:2" },
] as const;
export type AiSlot = (typeof AI_SLOTS)[number]["slot"];
export const isSlot = (s: string): s is AiSlot => AI_SLOTS.some((x) => x.slot === s);

export const PROMPT_MAX = 4000;
export const REFS_MAX = 4;
export const REF_BYTES_MAX = 10 * 1024 * 1024;
export const REF_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const N_MAX = 4;

/** pictures one admin may make in 24 hours (AI_IMAGE_DAILY_LIMIT, default 40): a guard on the OpenAI bill */
export const dailyLimit = (env: string | undefined) => {
  const n = Number(env);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : 40;
};

export interface AiRequest {
  mode: "generate" | "edit";
  prompt: string;
  style: AiStyle;
  size: AiSize;
  quality: AiQuality;
  background: AiBackground;
  n: number;
  model: string;
  /** edit: reference pictures already in ai-drafts (refs/{admin}/… uploaded by the browser, or drafts/… from the library) */
  refs: string[];
  title?: string;
}

const REF_PATH = /^(refs\/[0-9a-f-]{36}\/[\w.-]{1,120}|drafts\/[0-9a-f-]{36}\.(png|webp|jpg))$/;

/** checks a request from the back office; returns an error in Thai, or null */
export function checkRequest(r: AiRequest, adminId: string, usedToday: number, limit: number): string | null {
  const words = r.prompt.trim();
  if (words.length < 3) return "พิมพ์คำอธิบายภาพอย่างน้อย 3 ตัวอักษร";
  if (words.length > PROMPT_MAX) return `คำอธิบายยาวเกิน ${PROMPT_MAX.toLocaleString("th-TH")} ตัวอักษร`;
  if (!AI_STYLES.some((s) => s.id === r.style)) return "สไตล์ไม่ถูกต้อง";
  if (!AI_SIZES.some((s) => s.id === r.size)) return "ขนาดภาพไม่ถูกต้อง";
  if (!AI_QUALITY.some((s) => s.id === r.quality)) return "คุณภาพไม่ถูกต้อง";
  if (!AI_BACKGROUND.some((s) => s.id === r.background)) return "พื้นหลังไม่ถูกต้อง";
  if (!AI_MODELS.some((m) => m.id === r.model)) return "โมเดลไม่ถูกต้อง";
  if (!Number.isInteger(r.n) || r.n < 1 || r.n > N_MAX) return `สร้างได้ครั้งละ 1–${N_MAX} ภาพ`;
  if (r.title && r.title.length > 80) return "ชื่อภาพยาวเกิน 80 ตัวอักษร";
  if (r.mode === "edit") {
    if (!r.refs.length) return "เลือกภาพอ้างอิงอย่างน้อย 1 ภาพ";
    if (r.refs.length > REFS_MAX) return `ใช้ภาพอ้างอิงได้ไม่เกิน ${REFS_MAX} ภาพ`;
    // a browser upload must be in this admin's own folder; library pictures are any draft
    if (r.refs.some((p) => !REF_PATH.test(p) || (p.startsWith("refs/") && p.split("/")[1] !== adminId))) return "ภาพอ้างอิงไม่ถูกต้อง";
  } else if (r.refs.length) return "สร้างจากข้อความไม่ใช้ภาพอ้างอิง";
  if (usedToday + r.n > limit) return `วันนี้สร้างครบ ${limit} ภาพแล้ว (ตั้งเพิ่มได้ที่ AI_IMAGE_DAILY_LIMIT)`;
  return null;
}

/** the words sent to OpenAI: the brand style first, then the admin's own words */
export function fullPrompt(style: AiStyle, words: string) {
  const s = AI_STYLES.find((x) => x.id === style)?.prompt ?? "";
  return (s ? `${s}\n\n${words.trim()}` : words.trim()).slice(0, 32000);
}

/** transparent needs PNG or WebP; everything here is saved as WebP (small, keeps transparency) */
export const outputFormat = () => "webp" as const;

/** OpenAI's error → words for the admin (never the raw message, which may echo the key's project) */
export function openAiError(status: number, code?: string | null): string {
  if (code === "moderation_blocked" || code === "content_policy_violation") return "OpenAI ไม่สร้างภาพนี้ตามนโยบายเนื้อหา ลองเปลี่ยนคำอธิบาย";
  if (status === 401) return "OPENAI_API_KEY ไม่ถูกต้องหรือถูกยกเลิก";
  if (status === 403) return "บัญชี OpenAI ยังใช้โมเดลภาพนี้ไม่ได้ (อาจต้องยืนยันองค์กรใน OpenAI Platform ก่อน)";
  if (status === 404) return "ไม่พบโมเดลนี้ในบัญชี OpenAI ลองเลือกโมเดลอื่น";
  if (status === 413) return "ภาพอ้างอิงใหญ่เกินไป";
  if (status === 429) return code === "insufficient_quota" ? "เครดิต OpenAI หมด เติมเงินที่ OpenAI Platform → Billing" : "เรียกถี่เกินไป รอสักครู่แล้วลองใหม่";
  if (status === 400) return "OpenAI ไม่รับคำขอนี้ (ขนาด คุณภาพ หรือพื้นหลังอาจไม่รองรับในโมเดลที่เลือก)";
  if (status === 0) return "เชื่อมต่อ OpenAI ไม่ได้หรือนานเกินไป ลองใหม่อีกครั้ง";
  return "OpenAI ขัดข้อง ลองใหม่อีกครั้ง";
}

/** a short, unique-enough id for OpenAI's safety_identifier (never the raw user id) */
export async function safetyId(adminId: string) {
  const data = new TextEncoder().encode(`fitpao:${adminId}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** the image's pixel size from the PNG / WebP / JPEG header (no image library needed) */
export function imageSize(buf: Uint8Array): { w: number; h: number } | null {
  const u32be = (o: number) => ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { w: u32be(16), h: u32be(20) };
  // WebP (RIFF....WEBP)
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45) {
    const chunk = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
    if (chunk === "VP8X") return { w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
    if (chunk === "VP8 ") return { w: (buf[26] | (buf[27] << 8)) & 0x3fff, h: (buf[28] | (buf[29] << 8)) & 0x3fff };
    if (chunk === "VP8L") {
      const b = buf[21] | (buf[22] << 8) | (buf[23] << 16) | (buf[24] << 24);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  // JPEG: walk the markers to the first SOFn
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) return null;
      const m = buf[o + 1];
      const len = (buf[o + 2] << 8) | buf[o + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (buf[o + 5] << 8) | buf[o + 6], w: (buf[o + 7] << 8) | buf[o + 8] };
      o += 2 + len;
    }
  }
  return null;
}

/** MIME type from the file's first bytes (what OpenAI sent, or what the admin uploaded) */
export function sniffType(buf: Uint8Array): "image/png" | "image/webp" | "image/jpeg" | null {
  if (buf[0] === 0x89 && buf[1] === 0x50) return "image/png";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57) return "image/webp";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  return null;
}
export const extOf = (t: "image/png" | "image/webp" | "image/jpeg") => (t === "image/png" ? "png" : t === "image/webp" ? "webp" : "jpg");
