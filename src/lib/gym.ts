/**
 * ยิมพาร์ทเนอร์: the rules, shared by the server, the pages and the tests (no database code; safe in the browser).
 *
 *  - products   day pass (one entry, `days` to use it), membership and trainer monthly pass (unlimited entries
 *               between starts_on and ends_on), the gym's own PT pack (`entries` sessions within `days`)
 *  - who buys   clients: day, member, pt · approved trainers: day, member, trainer (only while the gym's policy is "pass")
 *  - renewals   a membership or trainer pass bought while one is still running starts the day after it ends
 *  - the counter scanDecision(): what happens when staff scan a code
 *  - trainers   trainerAccess(): may an outside trainer train clients at this gym, and what it costs them (README 6.39)
 *  - entry      a client with a trainer pays the gym's day pass (members don't); a monthly plan buys its membership
 *  - money      fee and hold come from /admin/pricing (gym part) and are locked when the order is paid
 */
import { addDays, formatThaiDate } from "@/lib/dates";
import type { PricingCfg } from "@/lib/pricing";

export type GymProductKind = "day" | "member" | "trainer" | "pt";
export type TrainerPolicy = "member" | "pass" | "closed";
export type OrderStatus = "pending" | "paid" | "failed" | "refunded" | "canceled";

export const KIND_LABEL: Record<GymProductKind, string> = { day: "บัตรรายวัน", member: "สมาชิก", trainer: "บัตรเทรนเนอร์", pt: "PT ของยิม" };
export const POLICY: Record<TrainerPolicy, { short: string; label: string; body: string }> = {
  member: { short: "(ก)", label: "สมาชิกยิม หรือบัตรวันต่อครั้ง", body: "เทรนเนอร์ข้างนอกที่เป็นสมาชิกยิม (หรือมีบัตรเทรนเนอร์) ไม่เสียเพิ่ม ถ้ายังไม่เป็น ระบบหักบัตร 1 วันของยิมจากรายได้ทุกครั้งที่สอนที่นี่" },
  pass: { short: "(ข)", label: "บัตรเทรนเนอร์รายเดือน หรือบัตรวันต่อครั้ง", body: "เทรนเนอร์ข้างนอกซื้อบัตรเทรนเนอร์ของยิม (ราคายิมตั้งเอง) ถ้ายังไม่มี ระบบหักบัตร 1 วันของยิมจากรายได้ทุกครั้งที่สอนที่นี่" },
  closed: { short: "(ค)", label: "ไม่รับเทรนเนอร์ข้างนอก", body: "รับเฉพาะ PT ของยิมและเทรนเนอร์ประจำยิม เทรนเนอร์ข้างนอกเลือกยิมนี้ไม่ได้" },
};

export interface GymProduct { id: string; gym_id: string; kind: GymProductKind; name: string; note: string | null; price_satang: number; days: number; entries: number | null; active: boolean; sort: number }
export interface GymOrder {
  id: string; gym_id: string; buyer_id: string; kind: GymProductKind; name: string; price_satang: number; days: number;
  entries_total: number | null; entries_used: number; fee_pct: number | null; hold_days: number | null; status: OrderStatus;
  paid_at: string | null; starts_on: string | null; ends_on: string | null; code: string; created_at: string;
}

// ---------------------------------------------------------------- products
/** what each kind allows when a gym sets it up */
export const KIND_RULES: Record<GymProductKind, { days: [number, number]; defaultDays: number; entries: [number, number] | null; hint: string }> = {
  day: { days: [1, 90], defaultDays: 30, entries: null, hint: "เข้าได้ 1 ครั้ง ใช้ภายในจำนวนวันที่ตั้ง (เข้าซ้ำในวันเดียวกันได้) · ราคาต่ำสุดที่เปิดขายคือค่าเข้าของลูกค้าที่มากับเทรนเนอร์และเทรนเนอร์ข้างนอกด้วย" },
  member: { days: [7, 400], defaultDays: 30, entries: null, hint: "เข้าได้ไม่จำกัดตามจำนวนวัน ต่ออายุแล้ววันต่อจากของเดิม" },
  trainer: { days: [30, 400], defaultDays: 30, entries: null, hint: "สำหรับเทรนเนอร์ข้างนอกที่พาลูกค้ามาเทรน ใช้เมื่อเลือกนโยบาย (ข)" },
  pt: { days: [7, 400], defaultDays: 90, entries: [1, 100], hint: "PT ของยิมเอง นับครั้งตอนสแกนที่เคาน์เตอร์" },
};

/** a product the gym typed in, checked against its kind and the admin's price limits; satang */
export function checkProduct(p: { kind: GymProductKind; name: string; price_satang: number; days: number; entries: number | null }, cfg: PricingCfg): string | null {
  const r = KIND_RULES[p.kind];
  if (!r) return "ประเภทไม่ถูกต้อง";
  if (p.name.trim().length < 2 || p.name.trim().length > 60) return "ชื่อ 2–60 ตัวอักษร";
  if (!Number.isInteger(p.days) || p.days < r.days[0] || p.days > r.days[1]) return `จำนวนวัน ${r.days[0]}–${r.days[1]} วัน`;
  if (p.kind === "pt" && (!Number.isInteger(p.entries) || (p.entries ?? 0) < 1 || (p.entries ?? 0) > 100)) return "จำนวนครั้ง 1–100";
  if (!Number.isInteger(p.price_satang) || p.price_satang < 100 || p.price_satang > 10_000_000) return "ราคา ฿1–฿100,000";
  const g = cfg.gym;
  if (p.kind === "day" && (p.price_satang < g.passMin || p.price_satang > g.passMax)) return `บัตรรายวัน ${baht(g.passMin)}–${baht(g.passMax)}`;
  if (p.kind === "member" && p.price_satang < g.memberMin) return `สมาชิกอย่างน้อย ${baht(g.memberMin)}`;
  if (p.kind === "trainer" && p.price_satang < g.passMin) return `บัตรเทรนเนอร์อย่างน้อย ${baht(g.passMin)}`;
  return null;
}
const baht = (s: number) => `฿${(s / 100).toLocaleString("en-US")}`;

/** what a buyer with this role may buy here */
export function canBuy(kind: GymProductKind, buyer: "client" | "trainer" | "admin", policy: TrainerPolicy): string | null {
  if (buyer === "admin") return "บัญชีผู้ดูแลซื้อไม่ได้";
  if (kind === "trainer") {
    if (buyer !== "trainer") return "บัตรเทรนเนอร์สำหรับเทรนเนอร์เท่านั้น";
    if (policy !== "pass") return policy === "closed" ? "ยิมนี้ไม่รับเทรนเนอร์ข้างนอก" : "ยิมนี้ใช้แค่บัตรสมาชิกปกติ ไม่ต้องซื้อบัตรเทรนเนอร์";
  }
  if (kind === "pt" && buyer !== "client") return "PT ของยิมสำหรับลูกค้า";
  return null;
}

// ---------------------------------------------------------------- dates
/**
 * When a paid order can be used (YYYY-MM-DD, Bangkok). Memberships and trainer passes queue after the buyer's
 * latest one of the same kind at the same gym that is still running; day passes and PT start today.
 */
export function validity(kind: GymProductKind, days: number, today: string, runningEnds: (string | null)[] = []) {
  let start = today;
  if (kind === "member" || kind === "trainer") {
    const latest = runningEnds.filter((e): e is string => !!e && e >= today).sort().at(-1);
    if (latest) start = addDays(latest, 1);
  }
  return { starts_on: start, ends_on: addDays(start, days - 1) };
}

// ---------------------------------------------------------------- the counter
export type ScanResult =
  | { ok: true; useEntry: boolean; title: string; detail: string }
  | { ok: false; title: string; detail: string };

/** what the counter screen shows after a scan (actions/gym.ts gymScan) */
export type ScanState = (ScanResult & { name?: string; item?: string; code?: string; at: number }) | null;

/** minutes within which a second PT scan is taken as a double tap, not a new session */
export const PT_REPEAT_MIN = 60;

/** what happens when the counter scans this order's code (the server then records it; pure: tested) */
export function scanDecision(o: Pick<GymOrder, "kind" | "status" | "starts_on" | "ends_on" | "entries_total" | "entries_used">, today: string, lastScanAt: string | null, now: number): ScanResult {
  if (o.status === "refunded") return { ok: false, title: "คืนเงินแล้ว", detail: "บัตรนี้ถูกยกเลิกและคืนเงินแล้ว" };
  if (o.status !== "paid" || !o.starts_on || !o.ends_on) return { ok: false, title: "ยังไม่ได้ชำระเงิน", detail: "ให้ลูกค้าเปิดบัตรในแอปหลังจ่ายสำเร็จ" };
  if (today < o.starts_on) return { ok: false, title: "ยังไม่ถึงวันเริ่ม", detail: `ใช้ได้ตั้งแต่ ${formatThaiDate(o.starts_on, "short")}` };
  if (today > o.ends_on) return { ok: false, title: "หมดอายุแล้ว", detail: `ใช้ได้ถึง ${formatThaiDate(o.ends_on, "short")}` };
  const lastToday = !!lastScanAt && bangkokDate(lastScanAt) === today;
  if (o.kind === "member" || o.kind === "trainer") return { ok: true, useEntry: false, title: o.kind === "trainer" ? "บัตรเทรนเนอร์ใช้ได้" : "สมาชิกใช้ได้", detail: `ถึง ${formatThaiDate(o.ends_on, "short")}` };
  const total = o.entries_total ?? 1;
  const left = total - o.entries_used;
  if (o.kind === "day") {
    if (o.entries_used >= 1) return lastToday ? { ok: true, useEntry: false, title: "เข้าซ้ำวันนี้", detail: "ใช้บัตรไปแล้ววันนี้ เข้าซ้ำได้" } : { ok: false, title: "ใช้ไปแล้ว", detail: "บัตรรายวันนี้ใช้ไปแล้ว" };
    return { ok: true, useEntry: true, title: "บัตรรายวันใช้ได้", detail: "ใช้วันนี้" };
  }
  // PT
  if (lastScanAt && now - Date.parse(lastScanAt) < PT_REPEAT_MIN * 60_000) return { ok: false, title: "เพิ่งเช็คอินไปแล้ว", detail: `ไม่นับซ้ำภายใน ${PT_REPEAT_MIN} นาที` };
  if (left <= 0) return { ok: false, title: "ครบจำนวนครั้งแล้ว", detail: `ใช้ครบ ${total} ครั้ง` };
  return { ok: true, useEntry: true, title: `PT ครั้งที่ ${o.entries_used + 1}/${total}`, detail: `เหลือ ${left - 1} ครั้งหลังเช็คอินนี้` };
}

/** the Bangkok calendar day of a timestamp */
export function bangkokDate(iso: string) {
  return new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
}

/** the code people show at the counter: 8 characters without 0/O/1/I */
export const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function newCode(random: (n: number) => number) {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[random(CODE_ALPHABET.length)];
  return s;
}
/** what staff type or scan, tidied: spaces, dashes and lower case are fine; a full QR link works too */
export function cleanCode(raw: string) {
  const s = raw.trim().toUpperCase().replace(/^.*[/=]/, "").replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{8}$/.test(s) ? s : null;
}

// ---------------------------------------------------------------- outside trainers (README 6.39)
export interface TrainerAccess { ok: boolean; /** the day pass taken from their pay per session (0 = nothing) */ fee: number; /** their card runs until */ until: string | null; /** the gym's own trainer */ staff: boolean }
/**
 * May this trainer bring clients to this gym on that day, and what does each session cost them? Mirrors
 * trainer_entry_fee() in the database (the database decides what is charged when a session is booked).
 *  - a gym that doesn't sell in the app: yes, nothing here (the trainer sorts it out with the gym)
 *  - the gym's own trainers (เทรนเนอร์ประจำยิม): yes, nothing, even when it takes no outside trainers
 *  - (ค) closed: no
 *  - a card that day — (ก) a membership or trainer pass, (ข) the trainer pass — nothing more
 *  - no card: yes, and the gym's day pass (gyms.venue_fee_satang) comes off their pay for each session
 */
export function trainerAccess(gym: { partner: boolean; trainer_policy: TrainerPolicy; venue_fee_satang?: number; paused?: boolean }, orders: Pick<GymOrder, "kind" | "status" | "starts_on" | "ends_on">[], today: string, staff = false): TrainerAccess {
  const none = { fee: 0, until: null, staff: false };
  if (!gym.partner || gym.paused) return { ok: true, ...none };
  if (staff) return { ok: true, ...none, staff: true };
  if (gym.trainer_policy === "closed") return { ok: false, ...none };
  const card = orders
    .filter((o) => o.status === "paid" && o.starts_on && o.ends_on && o.starts_on <= today && today <= o.ends_on && (o.kind === "trainer" || (o.kind === "member" && gym.trainer_policy !== "pass")))
    .sort((a, b) => (b.ends_on ?? "").localeCompare(a.ends_on ?? ""))[0];
  return card ? { ok: true, ...none, until: card.ends_on } : { ok: true, ...none, fee: gym.venue_fee_satang ?? 0 };
}
/** sessions a month above which a 1-month card costs a trainer less than day passes (null: no day pass or no card on sale) */
export function cardPaysOffAt(dayPass: number, card: Pick<GymProduct, "price_satang" | "days"> | null) {
  return dayPass > 0 && card ? Math.ceil((card.price_satang / card.days) * 30 / dayPass) : null;
}

// ---------------------------------------------------------------- a monthly plan's membership (README 6.39)
/** the gym's membership for a number of months, at its own price: its member product of about that length, else
 *  its 1-month product × months, else its shortest member product's price a day × the days. null: it sells none. */
export function memberFor(products: Pick<GymProduct, "id" | "kind" | "name" | "price_satang" | "days" | "active">[], months: number): { price: number; productId: string; name: string; days: number } | null {
  const ms = products.filter((p) => p.kind === "member" && p.active).sort((a, b) => a.days - b.days);
  if (!ms.length) return null;
  const want = months * 30;
  const exact = ms.find((p) => p.days >= months * 28 && p.days <= months * 31);
  if (exact) return { price: exact.price_satang, productId: exact.id, name: exact.name, days: exact.days };
  const month = ms.find((p) => p.days >= 28 && p.days <= 31) ?? ms[0];
  const price = month.days >= 28 && month.days <= 31 ? month.price_satang * months : Math.round((month.price_satang / month.days) * want / 100) * 100;
  return { price, productId: month.id, name: `สมาชิก ${months} เดือน`, days: want };
}
/** is this client a member of the gym that day (a membership bought in the app)? Then they pay no day pass with a trainer */
export const isMember = (orders: Pick<GymOrder, "kind" | "status" | "starts_on" | "ends_on">[], day: string) =>
  orders.some((o) => o.kind === "member" && o.status === "paid" && !!o.starts_on && !!o.ends_on && o.starts_on <= day && day <= o.ends_on);

// ---------------------------------------------------------------- money (mirrors gym_balance() in the database)
export const net = (price: number, feePct: number) => price - Math.round((price * feePct) / 100);
export function gymWallet(orders: Pick<GymOrder, "status" | "price_satang" | "fee_pct" | "hold_days" | "paid_at">[], payouts: { status: string; amount_satang: number }[], now: number) {
  let cleared = 0, pending = 0, gross = 0, fees = 0;
  for (const o of orders) {
    if (o.status !== "paid" || !o.paid_at || o.fee_pct == null || o.hold_days == null) continue;
    const n = net(o.price_satang, o.fee_pct);
    gross += o.price_satang;
    fees += o.price_satang - n;
    if (Date.parse(o.paid_at) + o.hold_days * 86_400_000 <= now) cleared += n;
    else pending += n;
  }
  const out = payouts.filter((p) => p.status !== "failed");
  const taken = out.reduce((a, p) => a + p.amount_satang, 0);
  return {
    available: Math.max(0, cleared - taken), pending, gross, fees,
    processing: out.filter((p) => p.status === "processing").reduce((a, p) => a + p.amount_satang, 0),
    paidOut: out.filter((p) => p.status === "paid").reduce((a, p) => a + p.amount_satang, 0),
  };
}
