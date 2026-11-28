"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasChanges, parsePriceFiles, profileChanges } from "@/lib/coach";
import { closeRequest, loadCoachPage, tellAdmins, type RequestKind } from "@/lib/coach-data";
import { coachPrices } from "@/lib/coach-prices-data";
import { onlineAskError, pricesFromForm, type OnlinePriceAsk } from "@/lib/coach-prices";
import { formatTHB } from "@/lib/format";
import type { Package } from "@/types/db";
import { getSwitches } from "@/lib/switches";
import { getPricing } from "@/lib/pricing-data";
import { mayOwnPrice, monthlyPrice, priceAskError, sessionPrice, type PriceAsk } from "@/lib/pricing";
import { loadRank, RANKS } from "@/lib/rank";
import { onsiteProfile, planPricesOf } from "@/lib/onsite-data";
import { tiersFor } from "@/lib/features";
import { bahtField, onlineRows, onsiteNow, onsiteRows, sheetChanges, touched, type SheetResult } from "@/lib/price-sheet";
import { proofError } from "@/lib/pricing";
import type { ActionResult } from "./workouts";

const HERE = "/trainer/profile";

/**
 * โปรไฟล์ของฉัน: the trainer asks for a change to their public page. Nothing changes until the admin approves;
 * a new request replaces the one still waiting.
 */
export async function requestProfileChange(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const me = await requireRole("trainer");
  if (!me.approved_at) return { ok: false, error: "บัญชีเทรนเนอร์ยังไม่ได้รับอนุมัติ" };
  const db = createAdminClient();
  const now = await loadCoachPage(db, me.id);
  if (!now) return { ok: false, error: "ไม่พบโปรไฟล์" };
  const input: Record<string, unknown> = Object.fromEntries(["name", "photo_path", "social_url", "certs"].map((k) => [k, formData.get(k) ?? undefined]));
  // the words, years and specialties change at once on the same page (README 6.43, actions/self-edit.ts): not asked here
  Object.assign(input, { headline: now.headline ?? "", about: now.about ?? "", experience_years: String(now.experience_years ?? 0), specialties: now.specialties.join(", ") });
  const changes = profileChanges(me.id, now, input);
  if (typeof changes === "string") return { ok: false, error: changes };
  if (!hasChanges(changes)) return { ok: false, error: "ยังไม่มีอะไรเปลี่ยนจากหน้าปัจจุบัน" };
  // files this request brings stay; files of the one it replaces go
  const keep = [changes.photo_path, ...(changes.certs ?? []).map((c) => c.path)].filter((p): p is string => !!p);
  await closeRequest(db, me.id, "profile", keep);
  const { error } = await db.from("coach_profile_requests").insert({ trainer_id: me.id, kind: "profile", changes });
  if (error) return { ok: false, error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" };
  revalidatePath(HERE);
  return { ok: true };
}

const PRICE_HOME = "/trainer/prices";
const satang = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[,\s฿]/g, "");
  return /^\d{1,7}$/.test(s) ? Number(s) * 100 : NaN;
};

/**
 * ขอปรับราคา (README 6.30): a trainer on the standard or special price asks for a higher session price, with why and
 * the proof (files and/or a link). Never below the standard price of their rank nor above the cap; checked again when
 * the admin approves. Trainers who may set their own price change it on the same page instead (unless the admin
 * set theirs).
 */
export async function requestPriceChange(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const me = await requireRole("trainer");
  if (!me.approved_at) return { ok: false, error: "บัญชีเทรนเนอร์ยังไม่ได้รับอนุมัติ" };
  if (!(await getSwitches()).onsite) return { ok: false, error: "ยังไม่เปิดเทรนที่ยิม" };
  const db = createAdminClient();
  const [p, cfg, standing] = await Promise.all([onsiteProfile(me.id), getPricing(), loadRank(db, me.id, "onsite")]);
  const own = p?.own_rate != null ? { rate: p.own_rate, trial: p.own_trial ?? 0 } : null;
  const special = p?.admin_rate != null ? { rate: p.admin_rate, trial: p.admin_trial ?? 0 } : null;
  const session = sessionPrice(cfg, standing.rank, own, special);
  const month = monthlyPrice(cfg, standing.rank, p?.own_monthly ?? null, p?.admin_monthly ?? null);
  const current = { ...session, monthly: month.perMonth };
  if (mayOwnPrice(cfg, standing.rank) && current.source !== "admin") return { ok: false, error: "ระดับของคุณตั้งราคาเองได้ แก้ที่ช่องราคาของฉันได้เลย" };
  const files = parsePriceFiles(me.id, formData.get("files"));
  if (typeof files === "string") return { ok: false, error: files };
  const link = String(formData.get("link") ?? "").trim().slice(0, 300) || null;
  // the monthly price is optional (empty = keep it as it is)
  const rawMonthly = String(formData.get("monthly") ?? "").trim();
  const typed = cfg.monthly.on && rawMonthly ? satang(rawMonthly) : null;
  // unchanged = not asked for (an approval then leaves the monthly price as it is)
  const monthly = typed != null && typed !== current.monthly ? typed : null;
  const ask: PriceAsk = { rate: satang(formData.get("rate")), trial: satang(formData.get("trial")), ...(monthly != null ? { monthly } : {}), reason: String(formData.get("reason") ?? "").trim(), link, files };
  const bad = priceAskError(cfg, standing.rank, RANKS[standing.rank].label, current, ask);
  if (bad) return { ok: false, error: bad };
  // the files this request brings stay; the one it replaces takes its own
  await closeRequest(db, me.id, "price", files.map((f) => f.path));
  const { data: row, error } = await db.from("coach_profile_requests").insert({ trainer_id: me.id, kind: "price", changes: { ...ask, reason: ask.reason.slice(0, 500) } }).select("id").single();
  if (error) return { ok: false, error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" };
  await tellAdmins(db, { title: `${me.full_name} ขอปรับราคาเทรนที่ยิม`, body: `${formatTHB(current.rate)} → ${formatTHB(ask.rate)}/ครั้ง${ask.monthly != null ? ` · เหมาเดือน ${formatTHB(current.monthly)} → ${formatTHB(ask.monthly)}` : ""} · ตรวจหลักฐานและอนุมัติที่ คำขอจากเทรนเนอร์`, key: `price-req:${row.id}` });
  revalidatePath(PRICE_HOME);
  revalidatePath("/trainer/onsite/setup");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/**
 * ขอปรับราคาเทรนออนไลน์ (README 6.31): a coach asks for their own price for the online packages (each one not below
 * the package's price nor above 5 times it), with why and the proof. Approved, their clients pay it from the next
 * purchase or renewal.
 */
export async function requestOnlinePriceChange(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const me = await requireRole("trainer");
  if (!me.approved_at) return { ok: false, error: "บัญชีเทรนเนอร์ยังไม่ได้รับอนุมัติ" };
  const db = createAdminClient();
  const [{ data: pk }, current] = await Promise.all([
    db.from("packages").select("*").eq("is_active", true).gt("price_satang", 0).order("sort_order"),
    coachPrices(db, me.id),
  ]);
  const pkgs = (pk ?? []) as Package[];
  const files = parsePriceFiles(me.id, formData.get("files"));
  if (typeof files === "string") return { ok: false, error: files };
  const link = String(formData.get("link") ?? "").trim().slice(0, 300) || null;
  const ask: OnlinePriceAsk = { prices: pricesFromForm(pkgs, current, (k) => formData.get(k)), reason: String(formData.get("reason") ?? "").trim(), link, files };
  const bad = onlineAskError(pkgs, current, ask);
  if (bad) return { ok: false, error: bad };
  await closeRequest(db, me.id, "online_price", files.map((f) => f.path));
  const { data: row, error } = await db.from("coach_profile_requests").insert({ trainer_id: me.id, kind: "online_price", changes: { ...ask, reason: ask.reason.slice(0, 500) } }).select("id").single();
  if (error) return { ok: false, error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" };
  const first = ask.prices[0];
  const name = pkgs.find((p) => p.id === first.package_id)?.name ?? "แพ็กเกจ";
  await tellAdmins(db, { title: `${me.full_name} ขอปรับราคาเทรนออนไลน์`, body: `${name} ${formatTHB(first.price)}${ask.prices.length > 1 ? ` และอีก ${ask.prices.length - 1} แพ็ก` : ""} · ตรวจหลักฐานและอนุมัติที่ คำขอจากเทรนเนอร์`, key: `online-price-req:${row.id}` });
  revalidatePath(PRICE_HOME);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** take back a request still waiting (its new files are deleted) */
export async function withdrawProfileRequest(formData: FormData) {
  const me = await requireRole("trainer");
  const raw = formData.get("kind");
  const kind: RequestKind = raw === "bank" ? "bank" : raw === "price" ? "price" : raw === "online_price" ? "online_price" : "profile";
  await closeRequest(createAdminClient(), me.id, kind);
  revalidatePath(HERE);
  revalidatePath("/trainer/earnings");
  revalidatePath(PRICE_HOME);
  redirect(kind === "price" || kind === "online_price" ? PRICE_HOME : kind === "bank" && formData.get("back") === "earnings" ? "/trainer/earnings" : HERE);
}

/** "got it" on a decision (clears the menu badge) */
export async function dismissProfileDecision(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("id") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    await createAdminClient().from("coach_profile_requests").update({ seen_at: new Date().toISOString() }).eq("id", id).eq("trainer_id", me.id).neq("status", "pending");
  }
  revalidatePath("/trainer", "layout");
  redirect(formData.get("back") === "price" ? PRICE_HOME : HERE);
}

/**
 * ตารางปรับราคา (README 6.37): one form with every pack. Rows changed at the gym by a rank that sets its own price are
 * saved at once; everything else goes to the admin with one reason and proof, as one request per channel (online /
 * at the gym) that replaces the one waiting there (its prices come back prefilled, so nothing is lost).
 */
export async function submitPriceSheet(_: SheetResult | null, formData: FormData): Promise<SheetResult> {
  const me = await requireRole("trainer");
  if (!me.approved_at) return { ok: false, error: "บัญชีเทรนเนอร์ยังไม่ได้รับอนุมัติ" };
  const db = createAdminClient();
  const sw = await getSwitches();
  const [pk, coach, pendRes, cfg, standing, prof, plansAll] = await Promise.all([
    db.from("packages").select("*").eq("is_active", true).gt("price_satang", 0),
    coachPrices(db, me.id),
    db.from("coach_profile_requests").select("kind, changes").eq("trainer_id", me.id).eq("status", "pending").in("kind", ["price", "online_price"]),
    getPricing(),
    loadRank(db, me.id, "onsite"),
    onsiteProfile(me.id),
    planPricesOf(me.id),
  ]);
  const tiers = tiersFor(sw);
  const pkgs = ((pk.data ?? []) as Package[]).filter((x) => tiers.includes(x.tier ?? "standard"));
  const pend = (pendRes.data ?? []) as { kind: string; changes: Partial<PriceAsk> & Partial<OnlinePriceAsk> }[];
  const pendOnline = new Map((pend.find((r) => r.kind === "online_price")?.changes.prices ?? []).map((x) => [x.package_id, x.price]));
  const pendOnsite = pend.find((r) => r.kind === "price")?.changes;
  const mayOwn = mayOwnPrice(cfg, standing.rank);
  const now = onsiteNow(cfg, standing.rank, prof, plansAll.get(me.id) ?? new Map(), mayOwn);
  const pendRows: Record<string, number> = pendOnsite ? Object.fromEntries([
    ...((pendOnsite.fields ?? ["rate", "trial"]).filter((k) => k === "rate" || k === "trial").map((k) => [k, Number(pendOnsite[k as "rate" | "trial"])])),
    ...Object.entries(pendOnsite.plans ?? {}),
  ]) : {};
  const rows = [...onlineRows(pkgs, coach, pendOnline), ...(sw.onsite ? onsiteRows(cfg, standing.rank, now, mayOwn, mayOwn ? undefined : pendRows) : [])];
  const asked = new Map(rows.map((r) => [r.key, bahtField(formData.get(`price:${r.key}`))]));
  const { changes, error } = sheetChanges(rows, asked);
  if (error) return { ok: false, error };
  const hit = touched(rows, asked);
  if (!hit.size) return { ok: false, error: "ยังไม่มีราคาไหนเปลี่ยน ใส่ราคาใหม่ในช่องของแพ็กที่อยากปรับ" };
  const online = changes.filter((c) => c.row.group === "online");
  const onsite = changes.filter((c) => c.row.group !== "online");
  const needsAdmin = hit.has("online") || (hit.has("onsite") && !mayOwn);
  const files = parsePriceFiles(me.id, formData.get("files"));
  if (typeof files === "string") return { ok: false, error: files };
  const proof = { reason: String(formData.get("reason") ?? "").trim(), link: String(formData.get("link") ?? "").trim().slice(0, 300) || null, files };
  if (needsAdmin) {
    const bad = proofError(proof);
    if (bad) return { ok: false, error: bad };
  }
  const said: string[] = [];

  // at the gym, a rank that sets its own price: saved now (within the admin's range, checked above)
  if (hit.has("onsite") && mayOwn) {
    const get = (k: string) => onsite.find((c) => c.row.key === k)?.price;
    if (get("rate") != null || get("trial") != null) {
      const { error: e } = await db.from("onsite_profiles").upsert({ trainer_id: me.id, own_rate: get("rate") ?? now.rate, own_trial: get("trial") ?? now.trial });
      if (e) return { ok: false, error: e.message };
    }
    const plans = onsite.filter((c) => c.row.key !== "rate" && c.row.key !== "trial");
    if (plans.length) {
      const { error: e } = await db.from("onsite_plan_prices").upsert(plans.map((c) => ({ trainer_id: me.id, plan: c.row.key, price_satang: c.price, source: "own", updated_at: new Date().toISOString() })));
      if (e) return { ok: false, error: "ยังบันทึกราคารายแพ็กไม่ได้ (ให้แอดมินรันไฟล์ SQL 20261206000000_plan_prices.sql ก่อน)" };
    }
    said.push(`บันทึกราคาที่ยิม ${onsite.length} แพ็กแล้ว ใช้กับการขายหลังจากนี้`);
  }

  // to the admin: one request per channel touched, replacing the one waiting there
  if (hit.has("onsite") && !mayOwn) {
    const get = (k: string) => onsite.find((c) => c.row.key === k)?.price;
    const plans = Object.fromEntries(onsite.filter((c) => c.row.key !== "rate" && c.row.key !== "trial").map((c) => [c.row.key, c.price]));
    const fields = onsite.map((c) => c.row.key);
    const ask: PriceAsk = { rate: get("rate") ?? now.rate, trial: get("trial") ?? now.trial, plans, fields, ...proof, reason: proof.reason.slice(0, 500) };
    if (onsite.length) {
      await closeRequest(db, me.id, "price", files.map((f) => f.path));
      const { data: row, error: e } = await db.from("coach_profile_requests").insert({ trainer_id: me.id, kind: "price", changes: ask }).select("id").single();
      if (e) return { ok: false, error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" };
      await tellAdmins(db, { title: `${me.full_name} ขอปรับราคาเทรนที่ยิม`, body: `${onsite.length} แพ็ก เช่น ${onsite[0].row.label} ${formatTHB(onsite[0].row.current)} → ${formatTHB(onsite[0].price)} · ตรวจหลักฐานและอนุมัติที่ คำขอจากเทรนเนอร์`, key: `price-req:${row.id}` });
    } else await closeRequest(db, me.id, "price");
    said.push(onsite.length ? `ส่งราคาที่ยิม ${onsite.length} แพ็กให้แอดมินแล้ว` : "ยกเลิกคำขอราคาที่ยิมแล้ว");
  }
  if (hit.has("online")) {
    if (online.length) {
      const ask: OnlinePriceAsk = { prices: online.map((c) => ({ package_id: c.row.key.slice(2), price: c.price })), ...proof, reason: proof.reason.slice(0, 500) };
      await closeRequest(db, me.id, "online_price", files.map((f) => f.path));
      const { data: row, error: e } = await db.from("coach_profile_requests").insert({ trainer_id: me.id, kind: "online_price", changes: ask }).select("id").single();
      if (e) return { ok: false, error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" };
      await tellAdmins(db, { title: `${me.full_name} ขอปรับราคาเทรนออนไลน์`, body: `${online.length} แพ็กเกจ เช่น ${online[0].row.label} ${formatTHB(online[0].row.current)} → ${formatTHB(online[0].price)} · ตรวจหลักฐานและอนุมัติที่ คำขอจากเทรนเนอร์`, key: `online-price-req:${row.id}` });
    } else await closeRequest(db, me.id, "online_price");
    said.push(online.length ? `ส่งราคาออนไลน์ ${online.length} แพ็กเกจให้แอดมินแล้ว` : "ยกเลิกคำขอราคาออนไลน์แล้ว");
  }
  revalidatePath(PRICE_HOME);
  revalidatePath("/trainer", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true, message: said.join(" · ") };
}
