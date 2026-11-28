"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { AI_SLOTS, extOf, isSlot, sniffType } from "@/lib/ai-images";
import { getImage } from "@/lib/ai-images-data";

/**
 * AI images (README 6.48): the decisions on a picture. A draft is approved (copied to the public bucket ai-assets,
 * so the app can show it) or not; an approved picture can go in a place in the app or become a campaign banner.
 * Nothing here calls OpenAI (that's /api/admin/ai-images).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const BACK = "/admin/ai-images";
const back = (id: string) => `${BACK}/${id}`;

async function load(formData: FormData) {
  const ctx = await requireAdmin();
  const id = str(formData, "id");
  if (!UUID.test(id)) done(BACK, "ไม่พบภาพนี้", true);
  const img = await getImage(id);
  if (!img) done(BACK, "ไม่พบภาพนี้", true);
  return { ...ctx, id, img };
}

// the places in the app read the slots on every request; this also drops any cached copy
const refresh = () => revalidatePath("/", "layout");

/** approve: copy the draft to ai-assets/approved/{id}.{ext}; only then may the app use it */
export async function approveAiImage(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  if (img.status !== "draft" && img.status !== "rejected") done(back(id), "ภาพนี้ตัดสินแล้ว", true);
  const { data: file, error: dlErr } = await db.storage.from("ai-drafts").download(img.path);
  if (dlErr || !file) done(back(id), "เปิดไฟล์ภาพไม่ได้", true);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes) ?? "image/webp";
  const publicPath = `approved/${id}.${extOf(type)}`;
  const up = await db.storage.from("ai-assets").upload(publicPath, bytes, { contentType: type, upsert: true, cacheControl: "31536000" });
  if (up.error) done(back(id), "คัดลอกภาพไปที่ใช้งานไม่สำเร็จ", true);
  const title = str(formData, "title").slice(0, 80) || img.title;
  const { error } = await db.from("ai_images").update({ status: "approved", public_path: publicPath, title, decided_by: admin.id, decided_at: new Date().toISOString(), reject_reason: null }).eq("id", id);
  if (error) done(back(id), "อนุมัติไม่สำเร็จ", true);
  await audit(db, admin.id, "ai_image_approve", "ai_image", id, { title });
  refresh();
  done(back(id), "อนุมัติแล้ว ใส่ภาพนี้ในแอปได้ด้านล่าง");
}

export async function rejectAiImage(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  if (img.status !== "draft") done(back(id), "ปฏิเสธได้เฉพาะภาพที่รออนุมัติ", true);
  const reason = str(formData, "reason").slice(0, 300) || null;
  const { error } = await db.from("ai_images").update({ status: "rejected", reject_reason: reason, decided_by: admin.id, decided_at: new Date().toISOString() }).eq("id", id);
  if (error) done(back(id), "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "ai_image_reject", "ai_image", id, { reason });
  refresh();
  done(BACK, "บันทึกว่าไม่ผ่านแล้ว");
}

/** archive an approved picture that's no longer used (the database refuses while it's in a place in the app) */
export async function archiveAiImage(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  if (img.status !== "approved") done(back(id), "เก็บเข้ากรุได้เฉพาะภาพที่อนุมัติแล้ว", true);
  const { error } = await db.from("ai_images").update({ status: "archived" }).eq("id", id);
  if (error) done(back(id), /in use/.test(error.message) ? "ภาพนี้ยังใช้อยู่ในแอป เอาออกจากตำแหน่งก่อน" : "บันทึกไม่สำเร็จ", true);
  await db.storage.from("ai-assets").remove([img.public_path!]);
  await audit(db, admin.id, "ai_image_archive", "ai_image", id);
  refresh();
  done(back(id), "เก็บเข้ากรุแล้ว (เอาออกจากที่สาธารณะแล้ว)");
}

/** an archived or rejected picture goes back to waiting for a decision */
export async function restoreAiImage(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  if (img.status !== "archived" && img.status !== "rejected") done(back(id), "ภาพนี้ยังใช้งานอยู่", true);
  const { error } = await db.from("ai_images").update({ status: "draft", public_path: null, decided_by: null, decided_at: null, reject_reason: null }).eq("id", id);
  if (error) done(back(id), "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "ai_image_restore", "ai_image", id);
  refresh();
  done(back(id), "นำกลับมารออนุมัติแล้ว");
}

/** delete a draft or a rejected picture for good (its file too); approved pictures are archived instead */
export async function deleteAiImage(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  if (img.status !== "draft" && img.status !== "rejected") done(back(id), "ลบได้เฉพาะภาพร่างหรือภาพที่ไม่ผ่าน", true);
  const { error } = await db.from("ai_images").delete().eq("id", id);
  if (error) done(back(id), "ลบไม่สำเร็จ", true);
  await db.storage.from("ai-drafts").remove([img.path]);
  await audit(db, admin.id, "ai_image_delete", "ai_image", id, { prompt: img.prompt.slice(0, 200) });
  refresh();
  done(BACK, "ลบภาพแล้ว");
}

/** put an approved picture in a place in the app (replaces what was there) */
export async function setAiSlot(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  const slot = str(formData, "slot");
  if (!isSlot(slot)) done(back(id), "เลือกตำแหน่งในแอป", true);
  if (img.status !== "approved") done(back(id), "อนุมัติภาพก่อน แล้วจึงใส่ในแอป", true);
  const alt = (str(formData, "alt") || img.title || "").slice(0, 120);
  const { error } = await db.from("ai_image_slots").upsert({ slot, image_id: id, public_path: img.public_path!, alt, updated_by: admin.id }, { onConflict: "slot" });
  if (error) done(back(id), "ใส่ในแอปไม่สำเร็จ", true);
  await audit(db, admin.id, "ai_image_slot", "ai_image", id, { slot });
  refresh();
  done(back(id), `ใส่ที่ "${AI_SLOTS.find((s) => s.slot === slot)!.label}" แล้ว`);
}

/** take the picture out of a place: the app goes back to its own look there */
export async function clearAiSlot(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const slot = str(formData, "slot");
  const to = str(formData, "back") === "slots" ? `${BACK}?tab=slots` : BACK;
  if (!isSlot(slot)) done(to, "ไม่พบตำแหน่งนี้", true);
  const { data } = await db.from("ai_image_slots").delete().eq("slot", slot).select("image_id");
  await audit(db, admin.id, "ai_image_unslot", "ai_image", (data?.[0]?.image_id as string) ?? null, { slot });
  refresh();
  done(to, "เอาออกแล้ว ตำแหน่งนี้กลับไปใช้ภาพเดิมของแอป");
}

/** use an approved picture as a campaign's banner (copied into the promo bucket the campaigns already use) */
export async function useAsCampaignBanner(formData: FormData) {
  const { admin, db, id, img } = await load(formData);
  const campaign = str(formData, "campaign_id");
  if (!UUID.test(campaign)) done(back(id), "เลือกแคมเปญ", true);
  if (img.status !== "approved" || !img.public_path) done(back(id), "อนุมัติภาพก่อน", true);
  const { data: file, error: dlErr } = await db.storage.from("ai-assets").download(img.public_path);
  if (dlErr || !file) done(back(id), "เปิดไฟล์ภาพไม่ได้", true);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes) ?? "image/webp";
  // the promo bucket takes up to 2 MB: a banner from a 1536x1024 WebP is well under that
  if (bytes.byteLength > 2 * 1024 * 1024) done(back(id), "ภาพใหญ่เกิน 2 MB สำหรับแบนเนอร์ ลองสร้างแบบคุณภาพต่ำกว่า", true);
  const path = `campaigns/ai-${id.slice(0, 8)}-${Date.now()}.${extOf(type)}`;
  const up = await db.storage.from("promo").upload(path, bytes, { contentType: type, upsert: false, cacheControl: "31536000" });
  if (up.error) done(back(id), "คัดลอกภาพไม่สำเร็จ", true);
  const { data, error } = await db.from("campaigns").update({ banner_path: path }).eq("id", campaign).select("title").maybeSingle();
  if (error || !data) done(back(id), "ไม่พบแคมเปญนี้", true);
  await audit(db, admin.id, "ai_image_campaign", "campaign", campaign, { image: id, title: data.title });
  revalidatePath("/", "layout");
  done(back(id), `ใช้เป็นแบนเนอร์ "${data.title}" แล้ว`);
}
