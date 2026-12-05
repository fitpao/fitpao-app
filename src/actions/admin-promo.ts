"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { adFlags, checkAd, checkCampaign, checkVoucher } from "@/lib/promo";
import { AD_COLS } from "@/lib/promo-data";
import { adsPath } from "@/lib/payments/ads";
import { notify } from "@/lib/notify-onsite";
import { sniffType } from "@/lib/ai-images";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const COLOR = /^#[0-9a-fA-F]{6}$/;
/** a picture the admin's browser uploaded to promo/{campaigns|partners|ads|sponsors}/… */
const picture = (f: FormData, folder: "campaigns" | "partners" | "ads" | "sponsors") => {
  const p = str(f, "image_path");
  return p && new RegExp(`^${folder}/[\\w.-]{1,120}$`).test(p) ? p : null;
};
const baht = (f: FormData, k: string) => {
  const s = str(f, k);
  return s === "" ? null : Math.round(Number(s) * 100);
};

// ================================================================ campaigns
export async function adminSaveCampaign(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=campaigns";
  const c = {
    title: str(formData, "title"), subtitle: str(formData, "subtitle").slice(0, 140) || null, starts_on: str(formData, "starts_on"), ends_on: str(formData, "ends_on"),
    min_pct: Number(str(formData, "min_pct")), max_pct: Number(str(formData, "max_pct")), covers: formData.getAll("covers").map(String),
    festival: formData.get("festival") === "on", platform_pct: formData.get("festival") === "on" ? Number(str(formData, "platform_pct")) : 0,
  };
  const bad = checkCampaign(c);
  if (bad) done(BACK, bad, true);
  const partner = str(formData, "partner_id");
  const tone1 = COLOR.test(str(formData, "tone1")) ? str(formData, "tone1") : "#8a66f2";
  const tone2 = COLOR.test(str(formData, "tone2")) ? str(formData, "tone2") : "#6238dd";
  const { data, error } = await db.from("campaigns").insert({ ...c, partner_id: UUID.test(partner) ? partner : null, banner_path: picture(formData, "campaigns"), tone1, tone2, created_by: admin.id }).select("id").single();
  if (error) done(BACK, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "campaign_add", "campaign", data.id as string, { title: c.title, range: `${c.min_pct}-${c.max_pct}`, platform_pct: c.platform_pct });
  revalidatePath("/", "layout");
  done(BACK, "สร้างแคมเปญแล้ว ยิมและเทรนเนอร์เข้าร่วมได้จากหน้าโปรโมทของตัวเอง");
}
export async function adminToggleCampaign(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "campaign_id");
  if (!UUID.test(id)) done("/admin/promo?tab=campaigns", "ไม่พบแคมเปญ", true);
  const { data: c } = await db.from("campaigns").select("active, title").eq("id", id).maybeSingle();
  if (!c) done("/admin/promo?tab=campaigns", "ไม่พบแคมเปญ", true);
  await db.from("campaigns").update({ active: !c.active }).eq("id", id);
  await audit(db, admin.id, c.active ? "campaign_off" : "campaign_on", "campaign", id, { title: c.title });
  revalidatePath("/", "layout");
  done("/admin/promo?tab=campaigns", c.active ? "หยุดแคมเปญแล้ว ราคากลับเป็นปกติ (รายการที่ขายไปแล้วไม่เปลี่ยน)" : "เปิดแคมเปญแล้ว");
}

// ================================================================ partners and codes
export async function adminSavePartner(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=codes";
  const name = str(formData, "name");
  const kind = str(formData, "kind");
  const color = COLOR.test(str(formData, "color")) ? str(formData, "color") : "#321574";
  if (name.length < 2 || name.length > 60) done(BACK, "ชื่อพาร์ทเนอร์ 2–60 ตัวอักษร", true);
  if (!["brand", "bank", "clinic", "other"].includes(kind)) done(BACK, "เลือกประเภท", true);
  const { data, error } = await db.from("promo_partners").insert({ name, kind, color, logo_path: picture(formData, "partners") }).select("id").single();
  if (error) done(BACK, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "partner_add", "partner", data.id as string, { name });
  revalidatePath("/admin/promo");
  done(BACK, "เพิ่มพาร์ทเนอร์แล้ว");
}
export async function adminTogglePartner(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=codes";
  const id = str(formData, "partner_id");
  if (!UUID.test(id)) done(BACK, "ไม่พบพาร์ทเนอร์", true);
  const { data: p } = await db.from("promo_partners").select("active, name").eq("id", id).maybeSingle();
  if (!p) done(BACK, "ไม่พบพาร์ทเนอร์", true);
  await db.from("promo_partners").update({ active: !p.active }).eq("id", id);
  await audit(db, admin.id, p.active ? "partner_off" : "partner_on", "partner", id, { name: p.name });
  revalidatePath("/", "layout");
  done(BACK, p.active ? "ปิดพาร์ทเนอร์แล้ว โค้ดของพาร์ทเนอร์นี้ใช้ไม่ได้จนกว่าจะเปิด" : "เปิดพาร์ทเนอร์แล้ว");
}
export async function adminSaveVoucher(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=codes";
  const partner = str(formData, "partner_id");
  if (!UUID.test(partner)) done(BACK, "เลือกพาร์ทเนอร์", true);
  const kind = str(formData, "kind");
  const useAt = str(formData, "use_at");
  const v = {
    kind, value: kind === "pct" ? Number(str(formData, "value")) : (baht(formData, "value") ?? 0), max_off: kind === "pct" ? baht(formData, "max_off") : null, min_spend: baht(formData, "min_spend") ?? 0,
    use_at: useAt, applies_to: useAt === "app" ? formData.getAll("applies_to").map(String) : [], code: useAt === "partner" ? str(formData, "code").toUpperCase() : null,
    detail: str(formData, "detail"), quota: Number(str(formData, "quota")), starts_on: str(formData, "starts_on"), ends_on: str(formData, "ends_on"),
  };
  const bad = checkVoucher(v);
  if (bad) done(BACK, bad, true);
  const { data, error } = await db.from("vouchers").insert({ ...v, partner_id: partner }).select("id").single();
  if (error) done(BACK, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "voucher_add", "voucher", data.id as string, { partner, kind, value: v.value, use_at: useAt, quota: v.quota });
  revalidatePath("/", "layout");
  done(BACK, "สร้างโค้ดแล้ว ลูกค้าเก็บได้ที่หน้าดีลพิเศษ");
}
export async function adminToggleVoucher(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=codes";
  const id = str(formData, "voucher_id");
  if (!UUID.test(id)) done(BACK, "ไม่พบโค้ด", true);
  const { data: v } = await db.from("vouchers").select("active").eq("id", id).maybeSingle();
  if (!v) done(BACK, "ไม่พบโค้ด", true);
  await db.from("vouchers").update({ active: !v.active }).eq("id", id);
  await audit(db, admin.id, v.active ? "voucher_off" : "voucher_on", "voucher", id);
  revalidatePath("/", "layout");
  done(BACK, v.active ? "ปิดโค้ดแล้ว" : "เปิดโค้ดแล้ว");
}

// ================================================================ ads
/** pass or reject an ad before the owner pays (a note tells them what to change) */
export async function adminReviewAd(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const ok = str(formData, "outcome") === "approve";
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  if (!ok && note.length < 2) done(BACK, "ใส่เหตุผลให้เจ้าของโฆษณารู้ว่าต้องแก้อะไร", true);
  const now = new Date().toISOString();
  const { data: ad } = await db.from("ads").update({ status: ok ? "approved" : "rejected", note: note || null, note_at: note ? now : null, reviewed_by: admin.id, reviewed_at: now, updated_at: now })
    .eq("id", id).eq("status", "review").select("id, gym_id, created_by, headline").maybeSingle();
  if (!ad) done(BACK, "รายการนี้ถูกตรวจไปแล้ว", true);
  await audit(db, admin.id, ok ? "ad_approve" : "ad_reject", "ad", id, { note: note || undefined });
  if (ad.created_by) notify({ userId: ad.created_by as string, kind: "ad", title: ok ? "โฆษณาผ่านการตรวจแล้ว ชำระเงินเพื่อเริ่มแสดง" : "โฆษณายังไม่ผ่านการตรวจ", body: ok ? (ad.headline as string) : note, link: adsPath(!!ad.gym_id), key: `ad-review:${id}` });
  revalidatePath("/admin", "layout");
  done(BACK, ok ? "อนุมัติแล้ว เจ้าของชำระเงินแล้วโฆษณาจะเริ่มแสดง" : "ส่งกลับให้แก้แล้ว");
}
/** end a running ad for good (breaking the rules again, the owner asked): refunds, if any, are decided and recorded separately */
export async function adminStopAd(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  if (note.length < 2) done(BACK, "ใส่เหตุผลที่ยกเลิก เจ้าของโฆษณาจะเห็นข้อความนี้", true);
  const now = new Date().toISOString();
  const { data: ad } = await db.from("ads").update({ status: "canceled", held: false, hold_note: null, note, note_at: now, updated_at: now }).eq("id", id).in("status", ["active", "paused"]).select("id, gym_id, created_by").maybeSingle();
  if (!ad) done(BACK, "โฆษณานี้ไม่ได้แสดงอยู่", true);
  await audit(db, admin.id, "ad_stop", "ad", id, { note });
  if (ad.created_by) notify({ userId: ad.created_by as string, kind: "ad", title: "ทีมงานยกเลิกโฆษณาของคุณ", body: note, link: adsPath(!!ad.gym_id), key: `ad-stop:${id}` });
  revalidatePath("/", "layout");
  done(BACK, "ยกเลิกโฆษณาแล้ว แจ้งเจ้าของแล้ว");
}

/** pause a paid ad for now with a reason the owner sees; only the team turns it back on (the dates keep running) */
export async function adminHoldAd(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  if (note.length < 2) done(BACK, "ใส่เหตุผลที่หยุด เจ้าของโฆษณาจะเห็นข้อความนี้", true);
  const now = new Date().toISOString();
  const { data: ad } = await db.from("ads").update({ status: "paused", held: true, hold_note: note, note, note_at: now, updated_at: now }).eq("id", id).in("status", ["active", "paused"]).select("id, gym_id, created_by").maybeSingle();
  if (!ad) done(BACK, "หยุดได้เฉพาะโฆษณาที่ชำระแล้ว", true);
  await audit(db, admin.id, "ad_hold", "ad", id, { note });
  if (ad.created_by) notify({ userId: ad.created_by as string, kind: "ad", title: "ทีมงานหยุดโฆษณาของคุณชั่วคราว", body: note, link: adsPath(!!ad.gym_id), key: `ad-hold:${id}:${now}` });
  revalidatePath("/", "layout");
  done(BACK, "หยุดชั่วคราวแล้ว แจ้งเจ้าของแล้ว");
}
export async function adminReleaseAd(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  const now = new Date().toISOString();
  const { data: ad } = await db.from("ads").update({ status: "active", held: false, hold_note: null, note: note || null, note_at: note ? now : null, updated_at: now }).eq("id", id).eq("status", "paused").eq("held", true).select("id, gym_id, created_by").maybeSingle();
  if (!ad) done(BACK, "โฆษณานี้ไม่ได้ถูกทีมงานหยุดไว้", true);
  await audit(db, admin.id, "ad_release", "ad", id, { note: note || undefined });
  if (ad.created_by) notify({ userId: ad.created_by as string, kind: "ad", title: "โฆษณาของคุณกลับมาแสดงแล้ว", body: note || "ทีมงานตรวจแล้ว โฆษณาแสดงต่อตามวันที่เดิม", link: adsPath(!!ad.gym_id), key: `ad-release:${id}:${now}` });
  revalidatePath("/", "layout");
  done(BACK, "ให้แสดงต่อแล้ว");
}

const EDITABLE = ["review", "approved", "active", "paused"];
const AD_FIELDS = ["headline", "body", "cta", "tone", "goals"] as const;
/** correct an ad's wording, button, colour or audience (instead of rejecting it); the owner sees why. Not dates or money. */
export async function adminEditAd(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  if (note.length < 2) done(BACK, "บอกเจ้าของว่าแก้อะไรเพราะอะไร", true);
  const { data: cur } = await db.from("ads").select(`${AD_COLS}, created_by`).eq("id", id).maybeSingle();
  if (!cur || !EDITABLE.includes(cur.status as string)) done(BACK, "แก้ได้เฉพาะโฆษณาที่รอตรวจ รอชำระ หรือกำลังแสดง", true);
  const next = { headline: str(formData, "headline"), body: str(formData, "body"), cta: str(formData, "cta"), tone: str(formData, "tone"), goals: formData.getAll("goals").map(String).sort() };
  const bad = checkAd({ owner: cur.gym_id ? "gym" : "trainer", placement: cur.placement as string, ...next, daily: cur.daily_satang as number, days: cur.days as number });
  if (bad) done(BACK, bad, true);
  const was = { headline: cur.headline, body: cur.body ?? "", cta: cur.cta, tone: cur.tone, goals: [...((cur.goals as string[]) ?? [])].sort() } as Record<string, unknown>;
  const changed = Object.fromEntries(AD_FIELDS.filter((k) => JSON.stringify(was[k]) !== JSON.stringify(next[k])).map((k) => [k, [was[k], next[k]]]));
  if (!Object.keys(changed).length) done(BACK, "ยังไม่ได้เปลี่ยนอะไร", true);
  const now = new Date().toISOString();
  const { error } = await db.from("ads").update({
    ...next, body: next.body || null, flags: adFlags(`${next.headline} ${next.body}`), note, note_at: now, edited_at: now, edited_by: admin.id, updated_at: now,
  }).eq("id", id).eq("status", cur.status as string);
  if (error) done(BACK, "แก้ไม่สำเร็จ ลองอีกครั้ง", true);
  await audit(db, admin.id, "ad_edit", "ad", id, { changed, note });
  if (cur.created_by) notify({ userId: cur.created_by as string, kind: "ad", title: "ทีมงานแก้ไขโฆษณาของคุณ", body: note, link: adsPath(!!cur.gym_id), key: `ad-edit:${id}:${now}` });
  revalidatePath("/", "layout");
  done(BACK, "แก้ไขแล้ว แจ้งเจ้าของแล้ว");
}

// ================================================================ graphics for the home cards (README 6.54)
/**
 * The admin's own graphic for a card on the client home: a campaign's banner, an ad's picture, a sponsor's picture.
 * Upload (the browser puts it in promo/{folder}/…) or remove=1 to go back to the drawn card. The old file stays in the
 * bucket (it may be in a cached page); the picture shows on the next page load.
 */
const GRAPHIC = {
  campaign: { table: "campaigns", col: "banner_path", folder: "campaigns", back: "/admin/promo?tab=campaigns", what: "แคมเปญ" },
  ad: { table: "ads", col: "image_path", folder: "ads", back: "/admin/promo?tab=ads", what: "โฆษณา" },
  sponsor: { table: "promo_partners", col: "sponsor_path", folder: "sponsors", back: "/admin/promo?tab=codes", what: "สปอนเซอร์" },
} as const;
export async function adminSetGraphic(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const kind = str(formData, "kind") as keyof typeof GRAPHIC;
  const g = GRAPHIC[kind];
  if (!g) done("/admin/promo", "ข้อมูลไม่ถูกต้อง", true);
  const id = str(formData, "id");
  if (!UUID.test(id)) done(g.back, "ไม่พบรายการ", true);
  const remove = formData.get("remove") === "1";
  const path = remove ? null : picture(formData, g.folder);
  if (!remove && !path) done(g.back, "เลือกรูปก่อน (JPG, PNG หรือ WebP ไม่เกิน 2 MB)", true);
  const { data, error } = await db.from(g.table).update({ [g.col]: path }).eq("id", id).select("id");
  if (error || !data?.length) done(g.back, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, remove ? "promo_graphic_off" : "promo_graphic_on", kind === "sponsor" ? "partner" : kind, id, { path: path ?? undefined });
  revalidatePath("/", "layout");
  done(g.back, remove ? `เอารูป${g.what}ออกแล้ว กลับไปใช้การ์ดแบบเดิม` : `ใช้รูปกราฟิกของ${g.what}แล้ว ลูกค้าเห็นในหน้าแรก`);
}

/**
 * A gym's or trainer's own ad graphic (README 6.55): approve = copied from their private staging folder to the public
 * promo bucket and shown in place of the drawn card; turn down = the owner sees why, the ad keeps what it had.
 * The admin checks it fits the app's look (navy/orange, readable, no false claims) at the size it will show.
 */
export async function adminDecideAdGraphic(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/promo?tab=ads";
  const id = str(formData, "ad_id");
  const ok = str(formData, "outcome") === "approve";
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id)) done(BACK, "ไม่พบโฆษณา", true);
  if (!ok && note.length < 2) done(BACK, "ใส่เหตุผลที่ไม่อนุมัติรูป เจ้าของจะเห็น", true);
  const { data: ad } = await db.from("ads").select("id, headline, gym_id, trainer_id, image_pending").eq("id", id).maybeSingle();
  if (!ad?.image_pending) done(BACK, "ไม่มีรูปรออนุมัติ (อาจถูกจัดการไปแล้ว)", true);
  const staged = ad.image_pending as string;
  let shown: string | null = null;
  if (ok) {
    const { data: file } = await db.storage.from("pic-staging").download(staged);
    const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
    const type = bytes ? sniffType(bytes) : null;
    if (!bytes || !type || bytes.byteLength > 2 * 1024 * 1024) done(BACK, "เปิดรูปนี้ไม่ได้หรือใหญ่เกิน 2 MB ให้เจ้าของส่งใหม่", true);
    shown = `ads/${id.slice(0, 8)}-${Date.now()}.${type === "image/jpeg" ? "jpg" : type.split("/")[1]}`;
    const up = await db.storage.from("promo").upload(shown, bytes, { contentType: type, cacheControl: "31536000", upsert: false });
    if (up.error) done(BACK, "คัดลอกรูปไม่สำเร็จ ลองอีกครั้ง", true);
  }
  // only if it is still the same picture (the owner may have sent a newer one meanwhile)
  const patch = ok ? { image_path: shown, image_pending: null, image_by: null, image_note: null } : { image_pending: null, image_by: null, image_note: note };
  const { data: took } = await db.from("ads").update(patch).eq("id", id).eq("image_pending", staged).select("id");
  if (!took?.length) {
    if (shown) await db.storage.from("promo").remove([shown]);
    done(BACK, "เจ้าของเพิ่งส่งรูปใหม่ ลองดูอีกครั้ง", true);
  }
  await db.storage.from("pic-staging").remove([staged]);
  await audit(db, admin.id, ok ? "ad_graphic_approve" : "ad_graphic_reject", "ad", id, { headline: ad.headline as string, note: note || undefined });
  const owners = ad.trainer_id ? [ad.trainer_id as string] : ((await db.from("gym_staff").select("profile_id").eq("gym_id", ad.gym_id).eq("role", "owner")).data ?? []).map((o) => o.profile_id as string);
  notify(...owners.map((u) => ({
    userId: u, kind: "ad_graphic", link: adsPath(!ad.trainer_id), key: `ad-graphic:${id}:${Date.now()}`,
    title: ok ? "อนุมัติรูปโฆษณาแล้ว" : "รูปโฆษณายังไม่ผ่าน", body: ok ? `${ad.headline} แสดงด้วยรูปของคุณแล้ว` : note,
  })));
  revalidatePath("/", "layout");
  done(BACK, ok ? "อนุมัติรูปแล้ว แสดงในหน้าแรกลูกค้า" : "ส่งเหตุผลให้เจ้าของแล้ว");
}
