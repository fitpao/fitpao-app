/**
 * ดีล แคมเปญ และโฆษณา (phase 3, step 6): the rules shared by the server, the pages and the tests
 * (browser-safe; tested in promo.test.ts). Ported from the demo's market.ts.
 *
 *  - campaigns   the platform runs sale events; partner gyms and verified trainers join with a discount inside the
 *                range. The client pays the discounted price; at a festival the platform pays `platform_pct` points of
 *                it to the seller (subsidy), the seller bears the rest. Prices round to whole baht.
 *  - codes       a partner's code: in the app (applied for the client at checkout, the partner pays it, the seller
 *                still gets the full price) or at the partner's shop (the code is shown after collecting)
 *  - ads         home banner or top of search, always labelled โฆษณา; the admin reviews before the owner pays
 */
export type Item = "day" | "member" | "pt" | "pack";
export const ITEM_LABEL: Record<Item, string> = { day: "บัตรรายวัน", member: "สมาชิกยิม", pt: "PT ของยิม", pack: "แพ็กเทรนกับเทรนเนอร์" };
export const ITEMS: Item[] = ["day", "member", "pt", "pack"];

// ---------------------------------------------------------------- campaigns
export interface CampaignRow {
  id: string; title: string; subtitle: string | null; starts_on: string; ends_on: string; min_pct: number; max_pct: number; covers: Item[];
  festival: boolean; platform_pct: number; banner_path: string | null; partner_id: string | null; tone1: string; tone2: string; active: boolean;
}
export const isLive = (c: Pick<CampaignRow, "starts_on" | "ends_on" | "active">, today: string) => c.active && c.starts_on <= today && today <= c.ends_on;
export const daysLeft = (c: Pick<CampaignRow, "ends_on">, today: string) => Math.round((Date.parse(c.ends_on) - Date.parse(today)) / 86_400_000);
/** points of a discount the platform pays: festivals only, never more than the discount itself */
export const platformShare = (c: Pick<CampaignRow, "festival" | "platform_pct">, pct: number) => (c.festival ? Math.min(c.platform_pct, pct) : 0);
export const discounted = (price: number, pct: number) => Math.round((price * (100 - pct)) / 100 / 100) * 100;
export const subsidyFor = (list: number, platformPct: number) => (platformPct ? Math.round((list * platformPct) / 100 / 100) * 100 : 0);

export interface Priced { list: number; price: number; pct: number; subsidy: number; campaignId: string | null; campaignTitle: string | null }
/** the best live campaign this seller joined for this item, applied to a list price */
export function campaignPrice(list: number, item: Item, joins: { pct: number; campaign: CampaignRow }[], today: string): Priced {
  let best: { pct: number; campaign: CampaignRow } | null = null;
  for (const j of joins) if (isLive(j.campaign, today) && j.campaign.covers.includes(item) && (!best || j.pct > best.pct)) best = j;
  if (!best) return { list, price: list, pct: 0, subsidy: 0, campaignId: null, campaignTitle: null };
  const price = Math.max(100, discounted(list, best.pct));
  return { list, price, pct: best.pct, subsidy: Math.min(list - price, subsidyFor(list, platformShare(best.campaign, best.pct))), campaignId: best.campaign.id, campaignTitle: best.campaign.title };
}
export function checkJoin(c: Pick<CampaignRow, "min_pct" | "max_pct" | "ends_on" | "active">, pct: number, today: string): string | null {
  if (!c.active || c.ends_on < today) return "แคมเปญนี้จบแล้ว";
  if (!Number.isInteger(pct) || pct < c.min_pct || pct > c.max_pct) return `ส่วนลด ${c.min_pct}–${c.max_pct}%`;
  return null;
}
export function checkCampaign(c: { title: string; starts_on: string; ends_on: string; min_pct: number; max_pct: number; covers: string[]; festival: boolean; platform_pct: number }): string | null {
  if (c.title.trim().length < 2 || c.title.length > 60) return "ชื่อแคมเปญ 2–60 ตัวอักษร";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.starts_on) || !/^\d{4}-\d{2}-\d{2}$/.test(c.ends_on) || c.ends_on < c.starts_on) return "วันที่ไม่ถูกต้อง";
  if (Date.parse(c.ends_on) - Date.parse(c.starts_on) > 90 * 86_400_000) return "แคมเปญยาวได้ไม่เกิน 90 วัน";
  if (!Number.isInteger(c.min_pct) || !Number.isInteger(c.max_pct) || c.min_pct < 5 || c.max_pct > 70 || c.max_pct < c.min_pct) return "ช่วงส่วนลด 5–70% (ต่ำสุดไม่เกินสูงสุด)";
  if (!c.covers.length || c.covers.some((x) => !(ITEMS as string[]).includes(x))) return "เลือกสิ่งที่ลดราคาอย่างน้อย 1 อย่าง";
  if (c.festival && (!Number.isInteger(c.platform_pct) || c.platform_pct < 1 || c.platform_pct > Math.min(30, c.min_pct))) return `เทศกาล: ฟิตเป้าร่วมออก 1–${Math.min(30, c.min_pct)}% (ไม่เกินส่วนลดต่ำสุด)`;
  return null;
}

// ---------------------------------------------------------------- partner codes
export interface VoucherRow {
  id: string; partner_id: string; kind: "pct" | "amount"; value: number; max_off: number | null; min_spend: number; use_at: "app" | "partner";
  applies_to: Item[]; detail: string; quota: number; starts_on: string; ends_on: string; active: boolean;
}
export const voucherLive = (v: Pick<VoucherRow, "active" | "starts_on" | "ends_on">, today: string) => v.active && v.starts_on <= today && today <= v.ends_on;
export const voucherTitle = (v: Pick<VoucherRow, "kind" | "value">) => (v.kind === "pct" ? `ส่วนลด ${v.value}%` : `ลด ${(v.value / 100).toLocaleString("th-TH")} บาท`);
/** what a code takes off this price (0 below the minimum spend; never below ฿1 left to pay) */
export function voucherOff(v: Pick<VoucherRow, "kind" | "value" | "max_off" | "min_spend">, price: number) {
  if (price < v.min_spend || price <= 100) return 0;
  const raw = v.kind === "pct" ? Math.min(v.max_off ?? Infinity, Math.round((price * v.value) / 100 / 100) * 100) : v.value;
  return Math.max(0, Math.min(raw, price - 100));
}
/** the collected in-app code that saves the most on this item (applied for the client, like auto-select) */
export function bestVoucher<C extends { id: string; voucher: VoucherRow }>(claims: C[], item: Item, price: number, today: string) {
  let best: { claim: C; off: number } | null = null;
  for (const c of claims) {
    if (c.voucher.use_at !== "app" || !c.voucher.applies_to.includes(item) || !voucherLive(c.voucher, today)) continue;
    const off = voucherOff(c.voucher, price);
    if (off > 0 && (!best || off > best.off)) best = { claim: c, off };
  }
  return best;
}
export function checkVoucher(v: { kind: string; value: number; max_off: number | null; min_spend: number; use_at: string; applies_to: string[]; code: string | null; detail: string; quota: number; starts_on: string; ends_on: string }): string | null {
  if (v.kind !== "pct" && v.kind !== "amount") return "เลือกชนิดส่วนลด";
  if (v.kind === "pct" && (!Number.isInteger(v.value) || v.value < 1 || v.value > 90)) return "ส่วนลด 1–90%";
  if (v.kind === "amount" && (!Number.isInteger(v.value) || v.value < 100)) return "ส่วนลดอย่างน้อย ฿1";
  if (v.use_at === "app" && (!v.applies_to.length || v.applies_to.some((x) => !(ITEMS as string[]).includes(x)))) return "โค้ดในแอป: เลือกสิ่งที่ใช้ได้";
  if (v.use_at === "partner" && !/^[A-Z0-9-]{3,20}$/.test(v.code ?? "")) return "โค้ดที่ร้าน: ตัวอักษรอังกฤษพิมพ์ใหญ่/ตัวเลข 3–20 ตัว";
  if (v.detail.trim().length < 2 || v.detail.length > 140) return "รายละเอียด 2–140 ตัวอักษร";
  if (!Number.isInteger(v.quota) || v.quota < 1) return "จำนวนโค้ดอย่างน้อย 1";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.starts_on) || !/^\d{4}-\d{2}-\d{2}$/.test(v.ends_on) || v.ends_on < v.starts_on) return "วันที่ไม่ถูกต้อง";
  return null;
}

// ---------------------------------------------------------------- ads
export const AD_MIN_DAILY = 5000;
export const AD_MAX_DAYS = 60;
export type AdTone = "navy" | "orange" | "green";
export const AD_TONES: Record<AdTone, { label: string; bg: string; fg: string }> = {
  navy: { label: "ม่วงเข้ม", bg: "#321574", fg: "#ffffff" }, orange: { label: "ส้ม", bg: "#e2461c", fg: "#ffffff" }, green: { label: "เขียว", bg: "#0f7a4f", fg: "#ffffff" },
};
export const CTAS = { gym: ["ดูยิม", "ซื้อบัตร", "สมัครสมาชิก"], trainer: ["ดูโปรไฟล์", "จองเลย", "ทดลองเทรน"] } as const;
export const GOAL_LABEL: Record<string, string> = { fat_loss: "ลดไขมัน", recomp: "ลดไขมันเพิ่มกล้าม", muscle_gain: "เพิ่มกล้าม", health: "สุขภาพทั่วไป" };
/** a rough estimate, shown as such: about ฿0.10 a view */
export const estViews = (daily: number) => Math.round(daily / 10);
const CLAIMS: [RegExp, string][] = [
  [/\d+\s*(กก|กิโล|kg|โล)/i, "อ้างผลลดน้ำหนักเป็นตัวเลข"],
  [/(การันตี|รับประกัน|100\s*%|หายขาด|ถาวร|เห็นผลใน\s*\d+\s*วัน)/i, "คำรับประกันผลลัพธ์"],
  [/(รักษา|บำบัดโรค|เบาหวาน|ความดันลด)/i, "อ้างผลทางการแพทย์"],
];
/** wording health-service ads shouldn't use; the admin sees the flags when reviewing */
export const adFlags = (text: string) => CLAIMS.filter(([r]) => r.test(text)).map(([, l]) => l);
const CONTACT = /(?:\+?66|0)[\s-]?\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}|line\s*(id)?\s*[:：@]|ไลน์\s*[:：@]|https?:\/\//i;
export function checkAd(a: { owner: "gym" | "trainer"; placement: string; headline: string; body: string; cta: string; tone: string; goals: string[]; daily: number; days: number }): string | null {
  if (a.placement !== "home" && a.placement !== "search") return "เลือกตำแหน่งโฆษณา";
  if (a.headline.trim().length < 4 || a.headline.length > 40) return "หัวข้อ 4–40 ตัวอักษร";
  if (a.body.length > 80) return "รายละเอียดไม่เกิน 80 ตัวอักษร";
  if (!(CTAS[a.owner] as readonly string[]).includes(a.cta)) return "เลือกปุ่ม";
  if (!(a.tone in AD_TONES)) return "เลือกสี";
  if (a.goals.some((g) => !(g in GOAL_LABEL))) return "เป้าหมายไม่ถูกต้อง";
  if (!Number.isInteger(a.daily) || a.daily < AD_MIN_DAILY || a.daily > 1_000_000) return `งบต่อวัน ฿${AD_MIN_DAILY / 100}–฿10,000`;
  if (!Number.isInteger(a.days) || a.days < 1 || a.days > AD_MAX_DAYS) return `จำนวนวัน 1–${AD_MAX_DAYS}`;
  if (CONTACT.test(`${a.headline} ${a.body}`)) return "ไม่ใส่เบอร์โทร ไลน์ หรือลิงก์ในโฆษณา (ลูกค้าติดต่อผ่านแอป)";
  return null;
}
export interface AdRow {
  id: string; gym_id: string | null; trainer_id: string | null; placement: "home" | "search"; headline: string; body: string | null; cta: string; tone: AdTone;
  goals: string[]; daily_satang: number; days: number; amount_satang: number; status: string; starts_on: string | null; ends_on: string | null;
  /** the admin's graphic for the card (promo/ads/…; README 6.54) — shown instead of the drawn card */
  image_path?: string | null;
  /** a graphic the owner sent, waiting for the admin (their private pic-staging path; README 6.55), who sent it, when, and the admin's reason if turned down */
  image_pending?: string | null; image_by?: string | null; image_sent_at?: string | null; image_note?: string | null;
}
/** the graphic sizes the home cards use (README 6.55): the same size as the drawn cards they replace */
export const GRAPHIC_SIZE = {
  ad: { ratio: "8:3", px: "1200×450", cls: "aspect-[8/3]" },
  campaign: { ratio: "9:4", px: "1200×533", cls: "aspect-[9/4]" },
  sponsor: { ratio: "2:1", px: "1200×600", cls: "aspect-[2/1]" },
} as const;
export type GraphicKind = keyof typeof GRAPHIC_SIZE;
/**
 * a campaign banner the admin uploaded is a finished graphic (the whole card, README 6.54); a picture made with the AI
 * tool (campaigns/ai-…) is a background, with the campaign's words drawn over it
 */
export const isGraphicBanner = (path: string | null | undefined) => !!path && !/^campaigns\/ai-/.test(path);
export const adRunning = (a: Pick<AdRow, "status" | "starts_on" | "ends_on">, today: string) => a.status === "active" && !!a.starts_on && !!a.ends_on && a.starts_on <= today && today <= a.ends_on;
/**
 * Ads a client sees in a placement: running, matching their goal (or for everyone). The slots rotate: each view draws
 * ads at random, weighted by daily budget, so every running ad gets a share of views in line with what it pays.
 * (Always taking the biggest budget first left smaller ads with no views at all while their days ran out.)
 */
export function pickAds<A extends Pick<AdRow, "status" | "starts_on" | "ends_on" | "placement" | "goals" | "daily_satang" | "id">>(
  ads: A[], placement: "home" | "search", goal: string | null, today: string, n: number, rand: () => number = Math.random,
) {
  const pool = ads.filter((a) => a.placement === placement && adRunning(a, today) && (!a.goals.length || (goal != null && a.goals.includes(goal))));
  const out: A[] = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((x, a) => x + Math.max(1, a.daily_satang), 0);
    let r = rand() * total;
    let i = 0;
    while (i < pool.length - 1 && (r -= Math.max(1, pool[i].daily_satang)) >= 0) i++;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
/** the team stopped it for now (only the team turns it back on) */
/**
 * In-list ads (README 6.43): the paid cards go into the find-a-trainer and gym lists themselves, looking like the
 * results around them, at fixed places (2nd and 6th by default) with a small "โฆษณา". The same trainer or gym isn't shown
 * twice: it leaves its organic place (the order of the others doesn't change). Fewer results than a slot: the ad goes last.
 */
export function blendAds<T>(organic: T[], paid: T[], key: (t: T) => string, slots: number[] = [1, 5]): { item: T; ad: boolean }[] {
  const ads = paid.slice(0, slots.length);
  const adKeys = new Set(ads.map(key));
  const out: { item: T; ad: boolean }[] = organic.filter((t) => !adKeys.has(key(t))).map((item) => ({ item, ad: false }));
  ads.forEach((item, i) => out.splice(Math.min(slots[i], out.length), 0, { item, ad: true }));
  return out;
}
export const adHeld = (a: { status: string; held?: boolean | null }) => a.status === "paused" && !!a.held;
export const AD_STATUS: Record<string, { label: string; tone: "green" | "yellow" | "red" | "neutral" | "blue" }> = {
  review: { label: "รอทีมงานตรวจ", tone: "yellow" }, approved: { label: "ผ่านแล้ว รอชำระ", tone: "blue" }, rejected: { label: "ไม่ผ่าน", tone: "red" },
  active: { label: "กำลังแสดง", tone: "green" }, paused: { label: "หยุดชั่วคราว", tone: "neutral" }, canceled: { label: "ยกเลิก", tone: "neutral" },
  held: { label: "ทีมงานหยุดไว้", tone: "red" },
};
