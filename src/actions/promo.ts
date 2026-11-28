"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, requireRole } from "@/lib/auth";
import { requireGymStaff } from "@/lib/gym-data";
import { getSwitches } from "@/lib/switches";
import { mockAllowed } from "@/lib/payments";
import { adsPath, applyAdEvent, startAdCheckout } from "@/lib/payments/ads";
import { adFlags, checkAd, checkJoin, type CampaignRow } from "@/lib/promo";
import { eligible, today } from "@/lib/promo-data";
import { ownStaged } from "@/lib/self-edit";
import { tellAdmins } from "@/lib/coach-data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(path: string, message: string, isError = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
async function adsOn(path: string) {
  if (!(await getSwitches()).ads) back(path, "ดีลและโฆษณายังไม่เปิดให้บริการ", true);
}

// ================================================================ clients
/** collect a partner's code (one per client, never past the quota — claim_voucher locks and counts) */
export async function collectCode(formData: FormData) {
  const me = await requireRole("client");
  // collected from the home's codes row (README 6.49) or the deals page: back to where the client was (fixed list, no open redirect)
  const here = str(formData, "from") === "home" ? "/client" : "/client/deals";
  await adsOn(here);
  const id = str(formData, "voucher_id");
  if (!UUID.test(id)) back(here, "ไม่พบโค้ด", true);
  const { error } = await createAdminClient().rpc("claim_voucher", { p_voucher: id, p_client: me.id, p_source: "collect" });
  if (error) back(here, /quota|collected/.test(error.message) ? "โค้ดนี้ถูกเก็บหมดแล้ว" : "โค้ดนี้หมดเวลาแล้ว", true);
  revalidatePath("/client/deals");
  revalidatePath("/client");
  back(here, "เก็บโค้ดแล้ว");
}

/** may ads be picked by the client's goal from the intake? */
export async function setAdChoice(formData: FormData) {
  const me = await requireRole("client");
  const useGoal = formData.get("use_goal") === "on";
  await createAdminClient().from("ad_prefs").upsert({ client_id: me.id, use_goal: useGoal, updated_at: new Date().toISOString() });
  revalidatePath("/client", "layout");
  back("/client/deals", useGoal ? "โฆษณาจะเลือกตามเป้าหมายของคุณ" : "โฆษณาจะไม่ใช้เป้าหมายของคุณแล้ว");
}

// ================================================================ sellers: partner gyms (owner) and trainers
/** who is acting: a partner gym's owner for the gym, or a trainer for themselves */
async function seller(formData: FormData) {
  if (str(formData, "as") === "gym") {
    const { me, gym } = await requireGymStaff({ owner: true });
    return { me, owner: { gym: gym.id } as { gym?: string; trainer?: string }, path: adsPath(true), kind: "gym" as const };
  }
  const me = await requireRole("trainer");
  return { me, owner: { trainer: me.id } as { gym?: string; trainer?: string }, path: adsPath(false), kind: "trainer" as const };
}

/** join a campaign (or change the discount) */
export async function joinCampaign(formData: FormData) {
  const { me, owner, path, kind } = await seller(formData);
  await adsOn(path);
  const why = await eligible(owner);
  if (why) back(path, why, true);
  const id = str(formData, "campaign_id");
  const pct = Number(str(formData, "pct"));
  if (!UUID.test(id)) back(path, "ไม่พบแคมเปญ", true);
  const db = createAdminClient();
  const { data: c } = await db.from("campaigns").select("id, title, min_pct, max_pct, ends_on, active, covers").eq("id", id).maybeSingle();
  if (!c) back(path, "ไม่พบแคมเปญ", true);
  const bad = checkJoin(c as CampaignRow, pct, today());
  if (bad) back(path, bad, true);
  const covers = c.covers as string[];
  if (kind === "trainer" ? !covers.includes("pack") : !covers.some((x) => x !== "pack")) back(path, "แคมเปญนี้ไม่ได้ลดสิ่งที่คุณขาย", true);
  const col = owner.gym ? "gym_id" : "trainer_id";
  const { data: was } = await db.from("campaign_joins").select("id").eq("campaign_id", id).eq(col, (owner.gym ?? owner.trainer)!).maybeSingle();
  const { error } = was
    ? await db.from("campaign_joins").update({ pct, joined_by: me.id }).eq("id", was.id)
    : await db.from("campaign_joins").insert({ campaign_id: id, [col]: owner.gym ?? owner.trainer, pct, joined_by: me.id });
  if (error) back(path, "บันทึกไม่สำเร็จ", true);
  revalidatePath("/", "layout");
  back(path, was ? `เปลี่ยนส่วนลดเป็น ${pct}% แล้ว` : `เข้าร่วม ${c.title} ลด ${pct}% แล้ว`);
}
export async function leaveCampaign(formData: FormData) {
  const { owner, path } = await seller(formData);
  const id = str(formData, "campaign_id");
  if (!UUID.test(id)) back(path, "ไม่พบแคมเปญ", true);
  await createAdminClient().from("campaign_joins").delete().eq("campaign_id", id).eq(owner.gym ? "gym_id" : "trainer_id", (owner.gym ?? owner.trainer)!);
  revalidatePath("/", "layout");
  back(path, "ออกจากแคมเปญแล้ว ราคากลับเป็นปกติ (รายการที่ขายไปแล้วไม่เปลี่ยน)");
}

/** a new ad goes to the admin's review first; nothing is paid until it passes */
export async function createAd(formData: FormData) {
  const { me, owner, path, kind } = await seller(formData);
  await adsOn(path);
  const why = await eligible(owner);
  if (why) back(path, why, true);
  const a = {
    owner: kind, placement: str(formData, "placement"), headline: str(formData, "headline"), body: str(formData, "body"), cta: str(formData, "cta"), tone: str(formData, "tone"),
    goals: formData.getAll("goals").map(String), daily: Math.round(Number(str(formData, "daily")) * 100), days: Number(str(formData, "days")),
  };
  const bad = checkAd(a);
  if (bad) back(path, bad, true);
  const db = createAdminClient();
  const { count } = await db.from("ads").select("id", { count: "exact", head: true }).eq(owner.gym ? "gym_id" : "trainer_id", (owner.gym ?? owner.trainer)!).in("status", ["review", "approved"]);
  if ((count ?? 0) >= 3) back(path, "มีโฆษณารอตรวจหรือรอชำระ 3 รายการแล้ว", true);
  const { error } = await db.from("ads").insert({
    ...(owner.gym ? { gym_id: owner.gym } : { trainer_id: owner.trainer }), placement: a.placement, headline: a.headline, body: a.body || null, cta: a.cta, tone: a.tone,
    goals: a.goals, daily_satang: a.daily, days: a.days, amount_satang: a.daily * a.days, flags: adFlags(`${a.headline} ${a.body}`), created_by: me.id,
  });
  if (error) back(path, "ส่งโฆษณาไม่สำเร็จ", true);
  revalidatePath("/admin", "layout");
  back(path, "ส่งโฆษณาแล้ว ทีมงานตรวจภายใน 1 วันทำการ ผ่านแล้วค่อยชำระเงิน");
}

async function ownAd(formData: FormData) {
  const s = await seller(formData);
  const id = str(formData, "ad_id");
  if (!UUID.test(id)) back(s.path, "ไม่พบโฆษณา", true);
  const { data: ad } = await createAdminClient().from("ads").select("id, status, held, hold_note, gym_id, trainer_id, ends_on").eq("id", id).eq(s.owner.gym ? "gym_id" : "trainer_id", (s.owner.gym ?? s.owner.trainer)!).maybeSingle();
  if (!ad) back(s.path, "ไม่พบโฆษณา", true);
  return { ...s, ad };
}
export async function payAd(formData: FormData) {
  const { me, ad, path } = await ownAd(formData);
  await adsOn(path);
  if (ad.status !== "approved") back(path, "โฆษณานี้ยังไม่ผ่านการตรวจ หรือชำระแล้ว", true);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  let url: string;
  try {
    url = await startAdCheckout({ adId: ad.id, payerId: me.id, email: claims?.claims?.email as string | undefined });
  } catch (e) {
    back(path, e instanceof Error ? e.message : "เริ่มชำระเงินไม่สำเร็จ", true);
  }
  redirect(url);
}
/** pause / resume a paid ad (days keep counting: an ad runs on fixed dates) */
export async function pauseAd(formData: FormData) {
  const { ad, path } = await ownAd(formData);
  if (ad.held) back(path, `ทีมงานหยุดโฆษณานี้ไว้${ad.hold_note ? `: ${ad.hold_note}` : ""} ติดต่อทีมงานเพื่อเปิดอีกครั้ง`, true);
  const next = ad.status === "active" ? "paused" : ad.status === "paused" ? "active" : null;
  if (!next) back(path, "หยุดได้เฉพาะโฆษณาที่กำลังแสดง", true);
  await createAdminClient().from("ads").update({ status: next, updated_at: new Date().toISOString() }).eq("id", ad.id).eq("status", ad.status).eq("held", false);
  revalidatePath(path);
  back(path, next === "paused" ? "หยุดโฆษณาแล้ว (วันยังนับตามกำหนด)" : "แสดงโฆษณาต่อแล้ว");
}
/** withdraw an ad before paying */
export async function cancelAd(formData: FormData) {
  const { ad, path } = await ownAd(formData);
  if (!["review", "approved", "rejected"].includes(ad.status as string)) back(path, "ยกเลิกได้เฉพาะโฆษณาที่ยังไม่ชำระ", true);
  await createAdminClient().from("ads").update({ status: "canceled", updated_at: new Date().toISOString() }).eq("id", ad.id).eq("status", ad.status);
  revalidatePath("/admin", "layout");
  back(path, "ยกเลิกโฆษณาแล้ว");
}

/** Test mode only: the mock gateway's pay / fail buttons for an ad */
export async function simulateAdPayment(formData: FormData) {
  if (!mockAllowed()) throw new Error("Mock payments are disabled");
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const id = str(formData, "ad_id");
  const { data: ad } = await createAdminClient().from("ads").select("id, gym_id, created_by, provider, provider_ref, amount_satang").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!ad || ad.created_by !== me.id || ad.provider !== "mock") redirect("/");
  const ok = str(formData, "outcome") === "success";
  await applyAdEvent({ provider: "mock", paymentId: ad.id, providerRef: ad.provider_ref ?? undefined, status: ok ? "succeeded" : "failed", amountSatang: ad.amount_satang, currency: "THB", raw: { mock: true } });
  redirect(`${adsPath(!!ad.gym_id)}?status=${ok ? "success" : "canceled"}`);
}

/**
 * The owner's own graphic for their ad (README 6.55): it waits for the admin, who checks it fits the app's look (CI)
 * before it shows; until then the ad keeps its drawn card (or the picture already approved). The picture sits in the
 * owner's private pic-staging folder. `graphic_remove` = 1 takes the shown picture off (back to the drawn card).
 */
export async function sendAdGraphic(formData: FormData) {
  const { me, ad, path } = await ownAd(formData);
  await adsOn(path);
  const db = createAdminClient();
  const { data: cur } = await db.from("ads").select("image_path, image_pending, headline").eq("id", ad.id).maybeSingle();
  if (formData.get("graphic_remove") === "1" && !str(formData, "graphic")) {
    if (cur?.image_pending) await db.storage.from("pic-staging").remove([cur.image_pending as string]);
    await db.from("ads").update({ image_path: null, image_pending: null, image_by: null, image_sent_at: null }).eq("id", ad.id);
    revalidatePath(path);
    revalidatePath("/client");
    back(path, "เอารูปออกแล้ว โฆษณากลับไปใช้การ์ดแบบเดิม");
  }
  const staged = str(formData, "graphic");
  if (!ownStaged(me.id, staged)) back(path, "เลือกรูปก่อน (JPG หรือ PNG)", true);
  if (cur?.image_pending && cur.image_pending !== staged) await db.storage.from("pic-staging").remove([cur.image_pending as string]);
  const { error } = await db.from("ads").update({ image_pending: staged, image_by: me.id, image_sent_at: new Date().toISOString(), image_note: null }).eq("id", ad.id);
  if (error) back(path, "ส่งรูปไม่สำเร็จ ลองใหม่อีกครั้ง", true);
  await tellAdmins(db, { title: "รูปโฆษณารออนุมัติ", body: `${cur?.headline ?? "โฆษณา"} · ตรวจที่ หลังบ้าน → ดีลและโฆษณา → โฆษณา`, key: `ad-graphic:${ad.id}:${Date.now()}`, link: "/admin/promo?tab=ads" });
  revalidatePath(path);
  revalidatePath("/admin", "layout");
  back(path, "ส่งรูปให้แอดมินตรวจแล้ว อนุมัติแล้วจะแสดงแทนการ์ดเดิม");
}
