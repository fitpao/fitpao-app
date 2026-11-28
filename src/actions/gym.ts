"use server";

import { changed, gymBasicsIssue, splitList } from "@/lib/self-edit";
import { logSelfEdits, publishStaged } from "@/lib/self-edit-data";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { todayISO } from "@/lib/dates";
import { getPricing } from "@/lib/pricing-data";
import { GYM_COOKIE, myGyms, requireGymStaff } from "@/lib/gym-data";
import { checkProduct, cleanCode, KIND_RULES, scanDecision, type GymProductKind, type ScanState } from "@/lib/gym";
import { cleanRewardCode } from "@/lib/quests";
import { shortName } from "@/lib/reviews";
import { mockAllowed } from "@/lib/payments";
import { applyGymOrderEvent, passesPath, startGymCheckout } from "@/lib/payments/gym-orders";
import { BANK_KEY_MISSING, bankKey } from "@/lib/payouts";
import { seal } from "@/lib/payouts/seal";
import { bankAccountSchema, firstIssue, payoutAmountSchema } from "@/lib/validators";
import { ownPath } from "@/lib/coach";
import { tellAdmins } from "@/lib/coach-data";

function back(path: string, message: string, isError = false): never {
  redirect(`${path}?${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bahtToSatang = (raw: FormDataEntryValue | null) => {
  const n = Number(String(raw ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

// ================================================================ buying (clients and trainers)
/** Buy a gym product: every rule is checked on the server (lib/payments/gym-orders.ts), then off to the gateway */
export async function buyGymProduct(formData: FormData) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  const productId = String(formData.get("product_id") ?? "");
  const gymId = String(formData.get("gym_id") ?? "");
  const here = me.role === "trainer" ? `/trainer/gyms/${gymId}` : `/client/gyms/${gymId}`;
  if (!UUID.test(productId) || !UUID.test(gymId)) back(here, "ไม่พบรายการ", true);
  if (me.role === "trainer" && !me.approved_at) back(here, "บัญชีเทรนเนอร์ยังไม่ได้รับอนุมัติ", true);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  let url: string;
  try {
    url = await startGymCheckout({ buyer: me, email: claims?.claims?.email as string | undefined, productId });
  } catch (e) {
    back(here, e instanceof Error ? e.message : "เริ่มชำระเงินไม่สำเร็จ", true);
  }
  redirect(url);
}

/** Test mode only: the mock gateway's pay / fail buttons for a gym order (same path as the real webhook) */
export async function simulateGymPayment(formData: FormData) {
  if (!mockAllowed()) throw new Error("Mock payments are disabled");
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = String(formData.get("order_id") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const { data: order } = await createAdminClient().from("gym_orders").select("id, buyer_id, provider, provider_ref, price_satang").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!order || order.buyer_id !== me.id || order.provider !== "mock") redirect(passesPath(me.role));
  await applyGymOrderEvent({ provider: "mock", paymentId: order.id, providerRef: order.provider_ref ?? undefined, status: outcome === "success" ? "succeeded" : "failed", amountSatang: order.price_satang, currency: "THB", raw: { mock: true } });
  redirect(`${passesPath(me.role)}?status=${outcome === "success" ? "success" : "canceled"}`);
}

// ================================================================ the counter

/**
 * Staff scan or type the code from the buyer's app. The decision is lib/gym.ts scanDecision(); an entry is used with
 * a conditional update, so two quick scans of one PT pack can't both count.
 */
export async function gymScan(_: ScanState, formData: FormData): Promise<ScanState> {
  const { me, gym } = await requireGymStaff();
  const at = Date.now();
  const raw = String(formData.get("code") ?? "");
  // a quest reward (6 characters) is handed over here too
  const reward = cleanRewardCode(raw);
  if (reward) return redeemReward(gym.id, me.id, reward, at);
  const code = cleanCode(raw);
  if (!code) return { ok: false, title: "รหัสไม่ถูกต้อง", detail: "บัตรมี 8 ตัว เช่น ABCD2345 · รางวัลภารกิจมี 6 ตัว", at };
  const db = createAdminClient();
  const { data: o } = await db
    .from("gym_orders")
    .select("id, gym_id, buyer_id, kind, name, status, starts_on, ends_on, entries_total, entries_used, buyer:profiles!gym_orders_buyer_id_fkey(full_name)")
    .eq("code", code)
    .maybeSingle();
  if (!o || o.gym_id !== gym.id) return { ok: false, title: "ไม่พบบัตรของยิมนี้", detail: `รหัส ${code}`, code, at };
  const name = ((Array.isArray(o.buyer) ? o.buyer[0] : o.buyer) as { full_name: string } | null)?.full_name || "ผู้ใช้";
  const { data: last } = await db.from("gym_checkins").select("created_at").eq("order_id", o.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const d = scanDecision(o as Parameters<typeof scanDecision>[0], todayISO(), (last?.created_at as string | undefined) ?? null, at);
  const base = { name, item: o.name as string, code, at };
  if (!d.ok) return { ...d, ...base };
  if (d.useEntry) {
    const { data: used } = await db.from("gym_orders").update({ entries_used: (o.entries_used as number) + 1 }).eq("id", o.id).eq("entries_used", o.entries_used).select("id");
    if (!used?.length) return { ok: false, title: "สแกนซ้อนกัน", detail: "ลองสแกนอีกครั้ง", ...base };
  }
  await db.from("gym_checkins").insert({ gym_id: gym.id, order_id: o.id, buyer_id: o.buyer_id, kind: o.kind, used_entry: d.useEntry, staff_id: me.id });
  revalidatePath("/gym");
  return { ...d, ...base };
}

/** a quest reward shown at the counter: only this gym's, once, before it expires (a conditional update: no double use) */
async function redeemReward(gymId: string, staffId: string, code: string, at: number): Promise<ScanState> {
  const db = createAdminClient();
  const { data: c } = await db.from("quest_claims").select("id, reward_gym_id, reward_label, reward_status, reward_expires, used_at, client:profiles!quest_claims_client_id_fkey(full_name)").eq("reward_code", code).maybeSingle();
  if (!c || c.reward_gym_id !== gymId) return { ok: false, title: "ไม่พบรางวัลของยิมนี้", detail: `รหัส ${code}`, code, at };
  const name = shortName(((Array.isArray(c.client) ? c.client[0] : c.client) as { full_name: string } | null)?.full_name);
  const base = { name, item: c.reward_label as string, code, at };
  if (c.reward_status === "used") return { ok: false, title: "รางวัลนี้ใช้ไปแล้ว", detail: `ใช้เมื่อ ${new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(c.used_at as string))}`, ...base };
  if ((c.reward_expires as string) < todayISO()) return { ok: false, title: "รางวัลหมดอายุแล้ว", detail: `ใช้ได้ถึง ${c.reward_expires}`, ...base };
  const { data: used } = await db.from("quest_claims").update({ reward_status: "used", used_at: new Date(at).toISOString(), used_by: staffId }).eq("id", c.id).eq("reward_status", "ready").select("id");
  if (!used?.length) return { ok: false, title: "สแกนซ้อนกัน", detail: "ลองสแกนอีกครั้ง", ...base };
  revalidatePath("/gym/quests");
  return { ok: true, useEntry: false, title: "ให้รางวัลได้เลย", detail: "บันทึกว่าใช้แล้ว ใช้ซ้ำไม่ได้", ...base };
}

/** which gym the account is working at now (when it works at more than one) */
export async function gymSwitch(formData: FormData) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = String(formData.get("gym_id") ?? "");
  if ((await myGyms(me.id)).some((g) => g.id === id)) (await cookies()).set(GYM_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/gym");
}

// ================================================================ what the gym sells (owner)
/** trainer policy (ก)(ข)(ค) and pausing all sales. The entry for a client or an outside trainer is the gym's own day
 *  pass, kept in step by the database (README 6.39): no separate, cheaper entry to set any more. */
export async function gymSaveSettings(formData: FormData) {
  const { gym } = await requireGymStaff({ owner: true });
  const policy = String(formData.get("trainer_policy") ?? "");
  if (!["member", "pass", "closed"].includes(policy)) back("/gym/sell", "เลือกนโยบายเทรนเนอร์ข้างนอก", true);
  const paused = formData.get("paused") === "on";
  const { error } = await createAdminClient().from("gyms").update({ trainer_policy: policy, paused }).eq("id", gym.id);
  if (error) back("/gym/sell", error.message, true);
  revalidatePath("/", "layout");
  back("/gym/sell", paused ? "บันทึกแล้ว ตอนนี้ปิดการขายชั่วคราว" : "บันทึกการตั้งค่าแล้ว");
}

/** เทรนเนอร์ประจำยิม (owner, README 6.39): a trainer teaching here the gym counts as its own — no day pass for them,
 *  from now on (their sessions already booked here are cleared too); taken off, later bookings pay as outside trainers */
export async function gymSetOwnTrainer(formData: FormData) {
  const { gym, me } = await requireGymStaff({ owner: true });
  const trainer = String(formData.get("trainer_id") ?? "");
  const on = formData.get("on") === "1";
  const db = createAdminClient();
  const { data: teaches } = await db.from("trainer_slots").select("trainer_id").eq("gym_id", gym.id).eq("trainer_id", trainer).limit(1);
  if (!teaches?.length) back("/gym/sell", "เทรนเนอร์คนนี้ไม่ได้สอนที่ยิมนี้", true);
  if (on) {
    const { error } = await db.from("gym_trainers").upsert({ gym_id: gym.id, trainer_id: trainer, added_by: me.id }, { onConflict: "gym_id,trainer_id" });
    if (error) back("/gym/sell", "ยังตั้งไม่ได้ (ให้แอดมินรันไฟล์ SQL 20261207000000_gym_entry.sql ก่อน)", true);
    await db.from("onsite_sessions").update({ trainer_entry_satang: 0 }).eq("gym_id", gym.id).eq("trainer_id", trainer).eq("status", "booked");
  } else {
    await db.from("gym_trainers").delete().eq("gym_id", gym.id).eq("trainer_id", trainer);
  }
  revalidatePath("/gym/sell");
  back("/gym/sell", on ? "ตั้งเป็นเทรนเนอร์ประจำยิมแล้ว ไม่เสียค่าเข้าที่นี่" : "เอาออกจากเทรนเนอร์ประจำยิมแล้ว นัดใหม่คิดค่าเข้าตามนโยบาย");
}

/** add or edit one product (owner); orders already paid keep what they bought */
export async function gymSaveProduct(formData: FormData) {
  const { gym } = await requireGymStaff({ owner: true });
  const id = String(formData.get("product_id") ?? "");
  const kind = String(formData.get("kind") ?? "") as GymProductKind;
  if (!KIND_RULES[kind]) back("/gym/sell", "เลือกประเภท", true);
  const p = {
    kind,
    name: String(formData.get("name") ?? "").trim().replace(/\s+/g, " "),
    note: String(formData.get("note") ?? "").trim().slice(0, 200) || null,
    price_satang: bahtToSatang(formData.get("price")),
    days: Number(formData.get("days")),
    entries: kind === "day" ? 1 : kind === "pt" ? Number(formData.get("entries")) : null,
    active: formData.get("active") === "on",
    sort: Math.max(0, Math.min(999, Math.round(Number(formData.get("sort") ?? 0)) || 0)),
  };
  const bad = checkProduct(p, await getPricing());
  if (bad) back("/gym/sell", bad, true);
  const db = createAdminClient();
  if (id) {
    if (!UUID.test(id)) back("/gym/sell", "ไม่พบรายการ", true);
    const { data, error } = await db.from("gym_products").update(p).eq("id", id).eq("gym_id", gym.id).select("id");
    if (error || !data?.length) back("/gym/sell", error?.message ?? "ไม่พบรายการ", true);
  } else {
    const { error } = await db.from("gym_products").insert({ ...p, gym_id: gym.id });
    if (error) back("/gym/sell", error.message, true);
  }
  revalidatePath("/", "layout");
  back("/gym/sell", id ? `บันทึก ${p.name} แล้ว` : `เพิ่ม ${p.name} แล้ว`);
}

/** opening hours and what's inside (owner); name, address and map position stay with the admin */
/**
 * The owner's own gym page, live at once (README 6.43): logo, cover, hours, amenities and a few words (no phone, LINE,
 * e-mail or links). Pictures come from the owner's pic-staging folder; every change is logged in self_edits.
 * The name, address and map pin still go through the team.
 */
export async function gymSaveInfo(formData: FormData) {
  const { me, gym } = await requireGymStaff({ owner: true });
  const b = { open_hours: String(formData.get("open_hours") ?? "").trim().replace(/\s+/g, " "), amenities: splitList(String(formData.get("amenities") ?? "")), about: String(formData.get("about") ?? "").trim() };
  const issue = gymBasicsIssue(b);
  if (issue) back("/gym/info", issue, true);
  const db = createAdminClient();
  const { data: now } = await db.from("gyms").select("open_hours, amenities, about, logo_path, cover_path").eq("id", gym.id).single();
  const pic = async (kind: "logo" | "cover") => {
    const staged = String(formData.get(kind) ?? "");
    if (formData.get(`${kind}_remove`) === "1") return null;
    if (!staged) return (now?.[`${kind}_path`] as string | null) ?? null;
    const p = await publishStaged(db, me.id, staged, "gym-photos", gym.id, kind);
    if (!p) back("/gym/info", "อัปโหลดรูปไม่สำเร็จ ใช้รูป JPG หรือ PNG ไม่เกิน 2 MB", true);
    return p;
  };
  const after = { open_hours: b.open_hours || null, amenities: b.amenities, about: b.about || null, logo_path: await pic("logo"), cover_path: await pic("cover") };
  const before = { open_hours: now?.open_hours ?? null, amenities: now?.amenities ?? [], about: now?.about ?? null, logo_path: now?.logo_path ?? null, cover_path: now?.cover_path ?? null };
  const fields = changed(before, after) as string[];
  if (!fields.length) back("/gym/info", "ยังไม่ได้แก้อะไร", true);
  const { error } = await db.from("gyms").update(after).eq("id", gym.id);
  if (error) back("/gym/info", error.message, true);
  await logSelfEdits(db, me.id, { type: "gym", id: gym.id }, before, after, fields);
  revalidatePath("/", "layout");
  back("/gym/info", "บันทึกแล้ว ลูกค้าเห็นทันที");
}

// ================================================================ money (owner)
/** where the gym's withdrawals go; only the owner sets it (the admin cannot change it) */
/**
 * The gym's payout account (first one or a change) waits for the admin, like a trainer's (README 6.53): the admin
 * compares the name and the last 4 digits with the bank book page. Withdrawals keep going to the approved account
 * until then. A newer request replaces one still waiting.
 */
export async function gymSaveBank(formData: FormData) {
  const { me, gym } = await requireGymStaff({ owner: true });
  const parsed = bankAccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back("/gym/money", firstIssue(parsed.error), true);
  const key = bankKey();
  if (!key) back("/gym/money", BANK_KEY_MISSING, true);
  const book = String(formData.get("bank_book_path") ?? "");
  if (!ownPath(me.id, book)) back("/gym/money", "แนบรูปหน้าสมุดบัญชี (เห็นชื่อและเลขบัญชี)", true);
  const b = parsed.data;
  const db = createAdminClient();
  const now = new Date().toISOString();
  await db.from("gym_bank_requests").update({ status: "withdrawn", decided_at: now }).eq("gym_id", gym.id).eq("status", "pending");
  const { error } = await db.from("gym_bank_requests").insert({
    gym_id: gym.id, bank_code: b.bank_code, account_last4: b.account_number.slice(-4), holder_name: b.holder_name,
    account_enc: seal(b.account_number, key), bank_book_path: book, requested_by: me.id,
  });
  if (error) back("/gym/money", error.code === "23505" ? "มีคำขอรออยู่แล้ว ลองอีกครั้ง" : "ส่งไม่สำเร็จ ลองใหม่อีกครั้ง", true);
  await tellAdmins(db, { title: `${gym.name} ขอเปลี่ยนบัญชีรับเงิน`, body: `···${b.account_number.slice(-4)} · ${b.holder_name} · ตรวจที่ หลังบ้าน → คำขอเทรนเนอร์/ยิม`, key: `gym-bank-ask:${gym.id}:${Date.now()}` });
  revalidatePath("/gym/money");
  revalidatePath("/admin", "layout");
  back("/gym/money", "ส่งบัญชีให้แอดมินตรวจแล้ว ระหว่างนี้การถอนยังเข้าบัญชีเดิม");
}

/** ask for a transfer; the database checks the owner, the cleared balance and the bank account (request_gym_payout) */
export async function gymRequestPayout(formData: FormData) {
  const { gym } = await requireGymStaff({ owner: true });
  const parsed = payoutAmountSchema.safeParse(String(formData.get("amount") ?? ""));
  if (!parsed.success) back("/gym/money", firstIssue(parsed.error), true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_gym_payout", { p_gym: gym.id, p_amount: parsed.data });
  if (error) back("/gym/money", error.message, true);
  revalidatePath("/gym/money");
  revalidatePath("/admin", "layout");
  back("/gym/money", "ส่งคำขอถอนแล้ว แอดมินจะโอนเข้าบัญชีของยิม");
}
