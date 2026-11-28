"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { todayISO } from "@/lib/dates";
import { getSwitches } from "@/lib/switches";
import { applyFeeEdit, effectivePricing, MAX_PACK_OPTIONS, MONTHLY_MAX_MONTHS, MONTHLY_MAX_PLANS, PACK_MAX_SESSIONS, parsePricing, PRICING_MISSING, pricingDiff, PRICING_RANKS, toStored, type FeeEdit, type FeePart, type MonthlyPlan, type PackOption, type PricingCfg } from "@/lib/pricing";
import type { Rank } from "@/lib/rank";

const BACK = "/admin/pricing";
const RANK_NAME: Record<Rank, string> = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum" };

/** a number from the form, refused (with a readable reason) when missing or out of range */
function reader(formData: FormData) {
  const errors: string[] = [];
  const read = (name: string, label: string, min: number, max: number, opts: { int?: boolean; baht?: boolean } = {}) => {
    const raw = String(formData.get(name) ?? "").trim().replace(/,/g, "");
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < min || n > max || (opts.int && !Number.isInteger(n))) {
      errors.push(`${label} ต้องเป็น${opts.int ? "จำนวนเต็ม" : "ตัวเลข"} ${min.toLocaleString()}–${max.toLocaleString()}`);
      return min;
    }
    // money is typed in baht and kept in satang
    return opts.baht ? Math.round(n * 100) : n;
  };
  return { read, errors };
}

async function load() {
  const { admin, db } = await requireAdmin();
  const { data, error } = await db.from("platform_pricing").select("config").eq("id", 1).maybeSingle();
  if (error || !data) done(BACK, PRICING_MISSING, true);
  const raw = parsePricing(data.config);
  return { admin, db, raw, today: todayISO() };
}

async function save(ctx: Awaited<ReturnType<typeof load>>, next: PricingCfg, tab: string, what: string, message: string) {
  const { admin, db, raw } = ctx;
  const changed = pricingDiff(raw, next);
  if (!Object.keys(changed).length) done(`${BACK}?tab=${tab}`, "ไม่มีค่าที่เปลี่ยน");
  const { error } = await db.from("platform_pricing").update({ config: toStored(next), updated_at: new Date().toISOString(), updated_by: admin.id }).eq("id", 1);
  if (error) done(`${BACK}?tab=${tab}`, error.message, true);
  await audit(db, admin.id, "set_pricing", "setting", "pricing", { part: what, changed });
  // fee tables are on the trainer agreement, rank pages and checkout: every page reads them again
  revalidatePath("/", "layout");
  redirectDone(tab, message);
}
function redirectDone(tab: string, message: string, isError = false): never {
  return done(`${BACK}?tab=${tab}`, message, isError);
}

/**
 * Platform fee and payout hold by rank for one channel (online / onsite) or for gyms.
 * Admins only; the row is written with the server key (signed-in users can only read it). A rise on a channel
 * that is already selling needs NOTICE_DAYS' notice (the trainer agreement), so it is saved as a dated change.
 * Payments keep the fee they were paid under, so nothing already paid changes.
 */
export async function adminSaveFees(formData: FormData) {
  const ctx = await load();
  const part = String(formData.get("part") ?? "") as FeePart;
  if (!["online", "onsite", "gym"].includes(part)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  const tab = part;
  const { read, errors } = reader(formData);
  let edit: FeeEdit;
  if (part === "gym") {
    edit = { gymFeePct: read("gym_fee", "ค่าธรรมเนียมยิม", 0, 50), gymHoldDays: read("gym_hold", "วันรอถอนของยิม", 0, 30, { int: true }) };
  } else {
    const fee = {} as Record<Rank, number>, hold = {} as Record<Rank, number>;
    for (const r of PRICING_RANKS) {
      fee[r] = read(`fee_${r}`, `ค่าธรรมเนียม ${RANK_NAME[r]}`, 0, 50);
      hold[r] = read(`hold_${r}`, `วันรอถอน ${RANK_NAME[r]}`, 0, 30, { int: true });
    }
    edit = { fee, hold };
  }
  if (errors.length) redirectDone(tab, errors.join(" · "), true);
  const from = String(formData.get("from") ?? "") || ctx.today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from < ctx.today) redirectDone(tab, "วันที่มีผลต้องเป็นวันนี้หรือหลังจากนี้", true);

  const sw = await getSwitches();
  const live = part === "online" || (part === "onsite" && sw.onsite) || (part === "gym" && sw.gyms);
  const now = effectivePricing(ctx.raw, ctx.today);
  const res = applyFeeEdit(now, part, edit, from, ctx.today, live);
  if ("error" in res) redirectDone(tab, res.error, true);
  if (res.when === "same" && !ctx.raw.next) redirectDone(tab, "ไม่มีค่าที่เปลี่ยน");
  const label = part === "gym" ? "ค่าธรรมเนียมยิม" : part === "online" ? "ค่าธรรมเนียมออนไลน์" : "ค่าธรรมเนียมที่ยิม";
  await save(ctx, res.cfg, tab, label,
    res.when === "later"
      ? `ตั้ง${label}ใหม่ มีผลวันที่ ${from} เทรนเนอร์เห็นประกาศในหน้าระดับโค้ชและในสัญญาแล้ว`
      : `บันทึก${label}แล้ว ใช้กับการชำระเงินครั้งถัดไป รายการที่จ่ายแล้วไม่เปลี่ยน`);
}

/** drop a dated fee change before its day */
export async function adminCancelPendingFees(formData: FormData) {
  const ctx = await load();
  const tab = String(formData.get("tab") ?? "online");
  const now = effectivePricing(ctx.raw, ctx.today);
  if (!now.next) redirectDone(tab, "ไม่มีการเปลี่ยนที่รอมีผล", true);
  await save(ctx, { ...now, next: null }, tab, "ยกเลิกค่าธรรมเนียมที่รอมีผล", "ยกเลิกการเปลี่ยนที่รอมีผลแล้ว ใช้ค่าปัจจุบันต่อไป");
}

/** ที่ยิม prices: standard price per rank (ราคากลาง), who sets their own, ranges, pack discounts, travel */
export async function adminSaveSessionPricing(formData: FormData) {
  const ctx = await load();
  const { read, errors } = reader(formData);
  const now = effectivePricing(ctx.raw, ctx.today);
  const standard = {} as PricingCfg["session"]["standard"];
  for (const r of PRICING_RANKS) {
    const rate = read(`rate_${r}`, `ราคากลาง ${RANK_NAME[r]}`, 1, 100_000, { baht: true });
    const trial = read(`trial_${r}`, `ราคาทดลอง ${RANK_NAME[r]} (ไม่มีทดลองฟรี)`, 1, 100_000, { baht: true });
    if (trial > rate) errors.push(`ราคาทดลอง ${RANK_NAME[r]} ต้องไม่เกินราคาต่อครั้ง`);
    standard[r] = { rate, trial };
  }
  const ownFrom = String(formData.get("own_from") ?? "");
  if (ownFrom !== "none" && !(PRICING_RANKS as string[]).includes(ownFrom)) errors.push("เลือกระดับที่ตั้งราคาเองได้");
  // the packs by the session (README 6.36): row 0 is the trial (1 session); rows with no sessions or ticked off go
  const packs: PackOption[] = [];
  for (let i = 0; i < MAX_PACK_OPTIONS + 1; i++) {
    const raw = String(formData.get(`pack_sessions_${i}`) ?? "").trim();
    if (!raw || (i > 0 && formData.get(`pack_remove_${i}`) === "on")) continue;
    const sessions = Number(raw), off = Number(String(formData.get(`pack_off_${i}`) ?? "0").trim() || "0"), days = Number(formData.get(`pack_days_${i}`));
    if (!Number.isInteger(sessions) || sessions < 1 || sessions > PACK_MAX_SESSIONS) { errors.push(`จำนวนครั้ง 1–${PACK_MAX_SESSIONS}`); continue; }
    if (!(off >= 0 && off <= 50)) { errors.push(`ส่วนลดแพ็ก ${sessions} ครั้ง 0–50%`); continue; }
    if (!Number.isInteger(days) || days < 1 || days > 730) { errors.push(`อายุแพ็ก ${sessions} ครั้ง 1–730 วัน`); continue; }
    if (packs.some((x) => x.sessions === sessions)) { errors.push(`มีแพ็ก ${sessions} ครั้งซ้ำ`); continue; }
    packs.push({ sessions, off: sessions === 1 ? 0 : off, days });
  }
  packs.sort((a, b) => a.sessions - b.sessions);
  if (packs[0]?.sessions !== 1) errors.push("ต้องมีแพ็กทดลอง 1 ครั้ง");
  if (packs.length > MAX_PACK_OPTIONS) errors.push(`แพ็กเป็นครั้งได้ไม่เกิน ${MAX_PACK_OPTIONS} แบบ`);
  for (let i = 2; i < packs.length; i++) if (packs[i].off < packs[i - 1].off) errors.push(`แพ็ก ${packs[i].sessions} ครั้งต้องลดไม่น้อยกว่าแพ็ก ${packs[i - 1].sessions} ครั้ง`);
  const session: PricingCfg["session"] = {
    standard,
    ownFrom: ownFrom as PricingCfg["session"]["ownFrom"],
    rateMin: read("rate_min", "ราคาต่ำสุดต่อครั้ง", 1, 100_000, { baht: true }),
    rateMax: read("rate_max", "ราคาสูงสุดต่อครั้ง", 1, 100_000, { baht: true }),
    trialMin: read("trial_min", "ราคาทดลองต่ำสุด (ไม่มีทดลองฟรี)", 1, 100_000, { baht: true }),
    packs,
    travelMax: read("travel_max", "ค่าเดินทางสูงสุด", 0, 10_000, { baht: true }),
    // the biggest pack each rank may sell, and the days a client may change their mind (README 6.35)
    maxPack: Object.fromEntries(PRICING_RANKS.map((r) => [r, read(`max_pack_${r}`, `แพ็กใหญ่สุดของ ${RANK_NAME[r]}`, 1, PACK_MAX_SESSIONS, { int: true })])) as Record<Rank, number>,
    coolingOffDays: read("cooling_off", "วันที่ลูกค้าเปลี่ยนใจขอคืนเต็มได้", 0, 30, { int: true }),
  };
  if (session.rateMax < session.rateMin) errors.push("ราคาสูงสุดต้องไม่ต่ำกว่าราคาต่ำสุด");
  if (errors.length) redirectDone("onsite", errors.join(" · "), true);
  await save(ctx, { ...now, session }, "onsite", "ราคาที่ยิม", "บันทึกราคาที่ยิมแล้ว ใช้กับการขายครั้งถัดไป แพ็กที่ขายไปแล้วไม่เปลี่ยน");
}

/**
 * เหมารายเดือน at a gym (README 6.34): on/off, the standard monthly price per rank, the range for trainers who set
 * their own, and the plans (months + % off): rows left with no months are removed, an empty row adds one.
 * Plans already sold keep what was paid; offers for a length no longer sold can't be paid.
 */
export async function adminSaveMonthlyPricing(formData: FormData) {
  const ctx = await load();
  const { read, errors } = reader(formData);
  const now = effectivePricing(ctx.raw, ctx.today);
  const standard = {} as PricingCfg["monthly"]["standard"];
  for (const r of PRICING_RANKS) standard[r] = read(`month_${r}`, `ราคากลางเหมาเดือน ${RANK_NAME[r]}`, 1, 1_000_000, { baht: true });
  const plans: MonthlyPlan[] = [];
  for (let i = 0; i < MONTHLY_MAX_PLANS + 1; i++) {
    const m = String(formData.get(`plan_months_${i}`) ?? "").trim();
    if (!m || formData.get(`plan_remove_${i}`) === "on") continue;
    const months = Number(m), off = Number(String(formData.get(`plan_off_${i}`) ?? "0").trim() || "0");
    if (!Number.isInteger(months) || months < 1 || months > MONTHLY_MAX_MONTHS) { errors.push(`จำนวนเดือน 1–${MONTHLY_MAX_MONTHS}`); continue; }
    if (!Number.isFinite(off) || off < 0 || off > 50) { errors.push(`ส่วนลดแพ็ก ${months} เดือน 0–50%`); continue; }
    if (plans.some((x) => x.months === months)) { errors.push(`มีแพ็ก ${months} เดือนซ้ำ`); continue; }
    plans.push({ months, off });
  }
  plans.sort((a, b) => a.months - b.months);
  if (plans.length > MONTHLY_MAX_PLANS) errors.push(`แพ็กเหมาได้ไม่เกิน ${MONTHLY_MAX_PLANS} แบบ`);
  const on = formData.get("on") === "on";
  if (on && !plans.length) errors.push("ต้องมีอย่างน้อย 1 แพ็ก หรือปิดแพ็กเหมาเดือน");
  const monthly: PricingCfg["monthly"] = {
    on,
    standard,
    plans: plans.length ? plans : now.monthly.plans,
    min: read("month_min", "ราคาเหมาเดือนต่ำสุด", 1, 1_000_000, { baht: true }),
    maxMonths: Object.fromEntries(PRICING_RANKS.map((r) => [r, read(`max_months_${r}`, `เหมาเดือนนานสุดของ ${RANK_NAME[r]}`, 1, MONTHLY_MAX_MONTHS, { int: true })])) as Record<Rank, number>,
    max: read("month_max", "ราคาเหมาเดือนสูงสุด", 1, 1_000_000, { baht: true }),
  };
  if (monthly.max < monthly.min) errors.push("ราคาเหมาเดือนสูงสุดต้องไม่ต่ำกว่าต่ำสุด");
  for (const r of PRICING_RANKS) if (standard[r] > monthly.max) errors.push(`ราคากลางเหมาเดือน ${RANK_NAME[r]} เกินราคาสูงสุด`);
  if (errors.length) redirectDone("onsite", errors.join(" · "), true);
  await save(ctx, { ...now, monthly }, "onsite", "แพ็กเหมาเดือน", on ? "บันทึกแพ็กเหมาเดือนแล้ว ใช้กับการขายครั้งถัดไป แพ็กที่ขายไปแล้วไม่เปลี่ยน" : "ปิดการขายแพ็กเหมาเดือนแล้ว แพ็กที่ขายไปแล้วยังใช้ได้จนหมดอายุ");
}

/** what gyms may charge in the app */
export async function adminSaveGymLimits(formData: FormData) {
  const ctx = await load();
  const { read, errors } = reader(formData);
  const now = effectivePricing(ctx.raw, ctx.today);
  const gym = {
    ...now.gym,
    passMin: read("pass_min", "บัตรรายวันต่ำสุด", 1, 100_000, { baht: true }),
    passMax: read("pass_max", "บัตรรายวันสูงสุด", 1, 100_000, { baht: true }),
    memberMin: read("member_min", "สมาชิกรายเดือนต่ำสุด", 0, 1_000_000, { baht: true }),
    venueMax: read("venue_max", "ค่าเข้าต่อครั้งสูงสุด", 0, 100_000, { baht: true }),
    venueMonthMax: read("venue_month_max", "ค่าเข้าเหมาเดือนสูงสุด", 0, 100_000, { baht: true }),
  };
  if (gym.passMax < gym.passMin) errors.push("บัตรรายวันสูงสุดต้องไม่ต่ำกว่าต่ำสุด");
  if (errors.length) redirectDone("gym", errors.join(" · "), true);
  await save(ctx, { ...now, gym }, "gym", "ช่วงราคายิม", "บันทึกช่วงราคาของยิมแล้ว");
}
