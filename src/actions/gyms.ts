"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { isMapsLink, isShortMapsLink, latLngFromText, resolveMapsLink, type LatLng } from "@/lib/geo";
import { notify } from "@/lib/notify-onsite";

const LIST = "/admin/gyms";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type GymFields = { name: string; area: string | null; address: string | null; lat: number | null; lng: number | null; maps_url: string | null; open_hours: string | null; amenities: string[]; counter_price_satang: number };

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim().replace(/\s+/g, " ");

/**
 * The map position from what the admin pasted: a Google Maps link (short links are followed on the server) or
 * plain "lat, lng". Empty = no position yet (the gym can't be used for GPS check-ins until it has one).
 */
async function position(raw: string): Promise<{ at: LatLng | null; url: string | null } | { error: string }> {
  if (!raw) return { at: null, url: null };
  if (/^https?:\/\//i.test(raw)) {
    if (!isMapsLink(raw)) return { error: "ลิงก์ต้องเป็นของ Google Maps (https://maps.app.goo.gl/… หรือ https://www.google.com/maps/…)" };
    if (raw.length > 500) return { error: "ลิงก์ยาวเกินไป ใช้ปุ่มแชร์ใน Google Maps แล้วคัดลอกลิงก์สั้นแทน" };
    const full = isShortMapsLink(raw) ? await resolveMapsLink(raw) : raw;
    const at = full ? latLngFromText(full) : null;
    if (!at) return { error: "อ่านพิกัดจากลิงก์นี้ไม่ได้ ใน Google Maps กดค้างที่หมุดของยิม แล้วคัดลอกตัวเลขพิกัด (เช่น 13.7563, 100.5018) มาวางแทน" };
    return { at, url: raw };
  }
  const at = latLngFromText(raw);
  return at ? { at, url: null } : { error: "พิกัดไม่ถูกต้อง วางลิงก์ Google Maps หรือตัวเลขแบบ 13.7563, 100.5018" };
}

type Saved = { lat: number | null; lng: number | null; maps_url: string | null };

async function readGym(f: FormData, saved: Saved | null): Promise<GymFields | { error: string }> {
  const name = text(f, "name");
  if (name.length < 2 || name.length > 80) return { error: "ชื่อยิม 2–80 ตัวอักษร" };
  const area = text(f, "area"), address = text(f, "address"), hours = text(f, "open_hours");
  if (area.length > 60) return { error: "ย่าน/เขต ไม่เกิน 60 ตัวอักษร" };
  if (address.length > 300) return { error: "ที่อยู่ไม่เกิน 300 ตัวอักษร" };
  if (hours.length > 60) return { error: "เวลาเปิดไม่เกิน 60 ตัวอักษร" };
  const amenities = [...new Set(String(f.get("amenities") ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
  if (amenities.length > 15 || amenities.some((a) => a.length > 40)) return { error: "สิ่งอำนวยความสะดวกไม่เกิน 15 อย่าง อย่างละไม่เกิน 40 ตัวอักษร" };
  const priceRaw = String(f.get("counter_price") ?? "").trim() || "0";
  const price = Number(priceRaw);
  if (!Number.isFinite(price) || price < 0 || price > 10000) return { error: "ค่าเข้าหน้าเคาน์เตอร์ 0–10,000 บาท" };
  const mapsRaw = String(f.get("maps") ?? "").trim();
  // the same link as before: keep the position read last time (no need to follow a short link again)
  const pos = saved?.maps_url && mapsRaw === saved.maps_url && saved.lat != null && saved.lng != null
    ? { at: { lat: saved.lat, lng: saved.lng }, url: saved.maps_url }
    : await position(mapsRaw);
  if ("error" in pos) return pos;
  return {
    name, area: area || null, address: address || null, open_hours: hours || null, amenities,
    lat: pos.at?.lat ?? null, lng: pos.at?.lng ?? null, maps_url: pos.url,
    counter_price_satang: Math.round(price * 100),
  };
}

/** Add a gym, or save one (gym_id). Admins only; gyms is written with the server key (users can only read). */
export async function adminSaveGym(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  if (id && !UUID.test(id)) done(LIST, "ไม่พบยิม", true);
  const back = id ? `${LIST}/${id}` : backTo(formData.get("back"), LIST);
  const { data: before } = id
    ? await db.from("gyms").select("name, area, address, lat, lng, maps_url, open_hours, amenities, counter_price_satang").eq("id", id).maybeSingle()
    : { data: null };
  if (id && !before) done(LIST, "ไม่พบยิม", true);
  const g = await readGym(formData, before as Saved | null);
  if ("error" in g) done(back, g.error, true);

  if (!id) {
    const { data, error } = await db.from("gyms").insert(g).select("id").single();
    if (error || !data) done(back, error?.message.includes("gyms") ? "ยังไม่ได้รันไฟล์ SQL 20261116000000_phase2_foundation.sql ใน Supabase" : (error?.message ?? "บันทึกไม่ได้"), true);
    await audit(db, admin.id, "create_gym", "gym", data.id, { name: g.name, position: g.lat != null });
    revalidatePath(LIST);
    redirect(`${LIST}/${data.id}?ok=${encodeURIComponent(`เพิ่ม ${g.name} แล้ว${g.lat == null ? " ยังไม่มีพิกัด ใส่ได้ภายหลัง" : ""}`)}`);
  }

  const changed = Object.fromEntries(Object.entries(g).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((before as Record<string, unknown>)[k])).map(([k, v]) => [k, [(before as Record<string, unknown>)[k], v]]));
  if (!Object.keys(changed).length) done(back, "ไม่มีค่าที่เปลี่ยน");
  const { error } = await db.from("gyms").update(g).eq("id", id);
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "update_gym", "gym", id, { name: g.name, changed });
  revalidatePath(LIST, "layout");
  done(back, "บันทึกข้อมูลยิมแล้ว");
}

/** Hide a gym from everyone (keeps its history) or show it again */
export async function adminSetGymStatus(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID.test(id) || (status !== "active" && status !== "hidden")) done(LIST, "ข้อมูลไม่ถูกต้อง", true);
  const { data, error } = await db.from("gyms").update({ status }).eq("id", id).select("name").maybeSingle();
  if (error || !data) done(LIST, error?.message ?? "ไม่พบยิม", true);
  await audit(db, admin.id, status === "hidden" ? "hide_gym" : "show_gym", "gym", id, { name: data.name });
  revalidatePath(LIST, "layout");
  done(`${LIST}/${id}`, status === "hidden" ? "ซ่อนยิมแล้ว ผู้ใช้จะไม่เห็นยิมนี้ ประวัติยังอยู่" : "แสดงยิมอีกครั้งแล้ว");
}

// ================================================================ partners (step 2)
/** Open or close in-app selling for a gym (its staff can set products up before it opens) */
export async function adminSetGymPartner(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  const on = formData.get("partner") === "on";
  if (!UUID.test(id)) done(LIST, "ข้อมูลไม่ถูกต้อง", true);
  const { data, error } = await db.from("gyms").update({ partner: on }).eq("id", id).select("name").maybeSingle();
  if (error || !data) done(`${LIST}/${id}`, error?.message ?? "ไม่พบยิม", true);
  await audit(db, admin.id, on ? "gym_partner_on" : "gym_partner_off", "gym", id, { name: data.name });
  revalidatePath("/", "layout");
  done(`${LIST}/${id}`, on ? "เปิดขายในแอปแล้ว (ผู้ใช้เห็นเมื่อสวิตช์ยิมพาร์ทเนอร์เปิด)" : "ปิดขายในแอปแล้ว บัตรที่ขายไปยังใช้ได้");
}

/** Give an existing account the gym's pages (owner = prices and money; staff = the counter) */
export async function adminAddGymStaff(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = formData.get("role") === "owner" ? "owner" : "staff";
  const back = `${LIST}/${UUID.test(id) ? id : ""}`;
  if (!UUID.test(id) || !/^\S+@\S+\.\S+$/.test(email)) done(back, "ใส่อีเมลของบัญชีที่สมัครไว้แล้ว", true);
  const { data: found } = await db.rpc("admin_user_list", { p_search: email, p_role: null, p_status: null, p_limit: 5, p_offset: 0 });
  const user = ((found ?? []) as { id: string; email: string | null; full_name: string; role: string }[]).find((u) => u.email?.toLowerCase() === email);
  if (!user) done(back, "ไม่พบบัญชีนี้ ให้เจ้าของยิมสมัครที่หน้า สมัครสมาชิก ก่อน แล้วค่อยเพิ่ม", true);
  if (user.role === "admin") done(back, "บัญชีผู้ดูแลเป็นทีมงานยิมไม่ได้", true);
  const { error } = await db.from("gym_staff").upsert({ gym_id: id, profile_id: user.id, role, added_by: admin.id });
  if (error) done(back, error.message, true);
  await audit(db, admin.id, "gym_staff_add", "gym", id, { user_id: user.id, name: user.full_name, role });
  revalidatePath(back);
  done(back, `เพิ่ม ${user.full_name || email} เป็น${role === "owner" ? "เจ้าของยิม" : "พนักงาน"}แล้ว เข้าหน้ายิมได้ที่ /gym`);
}

export async function adminRemoveGymStaff(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  const userId = String(formData.get("user_id") ?? "");
  if (!UUID.test(id) || !UUID.test(userId)) done(LIST, "ข้อมูลไม่ถูกต้อง", true);
  const { data } = await db.from("gym_staff").delete().eq("gym_id", id).eq("profile_id", userId).select("role").maybeSingle();
  if (!data) done(`${LIST}/${id}`, "ไม่พบในทีมงาน", true);
  await audit(db, admin.id, "gym_staff_remove", "gym", id, { user_id: userId, role: data.role });
  revalidatePath(`${LIST}/${id}`);
  done(`${LIST}/${id}`, "เอาออกจากทีมงานยิมแล้ว");
}

/**
 * Record a refund made in the gateway's dashboard: the pass stops working at the counter and its money leaves the
 * gym's balance (if the gym already withdrew it, later sales cover it).
 */
export async function adminRefundGymOrder(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("gym_id") ?? "");
  const orderId = String(formData.get("order_id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  if (!UUID.test(id) || !UUID.test(orderId)) done(LIST, "ข้อมูลไม่ถูกต้อง", true);
  if (!note) done(`${LIST}/${id}`, "ใส่เหตุผลหรือเลขอ้างอิงการคืนเงิน", true);
  const { data, error } = await db.from("gym_orders").update({ status: "refunded", refunded_at: new Date().toISOString() }).eq("id", orderId).eq("gym_id", id).eq("status", "paid").select("price_satang, name").maybeSingle();
  if (error || !data) done(`${LIST}/${id}`, "รายการนี้ถูกจัดการไปแล้ว", true);
  await audit(db, admin.id, "gym_order_refund", "gym", id, { order_id: orderId, amount_satang: data.price_satang, item: data.name, note });
  revalidatePath(`${LIST}/${id}`);
  done(`${LIST}/${id}`, "บันทึกการคืนเงินแล้ว บัตรนี้ใช้ไม่ได้อีก");
}

/**
 * A gym's new payout account (README 6.53): approved = it becomes the account withdrawals go to; turned down = the
 * owner is told why (and the account already approved stays). The admin compares the name and the last 4 digits with
 * the bank book page first; the admin never types an account in.
 */
export async function adminDecideGymBank(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const back = backTo(formData.get("back"), "/admin/profile-requests");
  const id = text(formData, "id");
  const outcome = text(formData, "outcome");
  const note = text(formData, "note").slice(0, 300);
  if (!UUID.test(id) || !["approved", "rejected"].includes(outcome)) done(back, "ข้อมูลไม่ถูกต้อง", true);
  if (outcome === "rejected" && note.length < 5) done(back, "ใส่เหตุผลให้ยิม (อย่างน้อย 5 ตัวอักษร)", true);
  const { data: r } = await db.from("gym_bank_requests").select("id, gym_id, bank_code, account_last4, holder_name, account_enc, requested_by, status").eq("id", id).maybeSingle();
  if (!r || r.status !== "pending") done(back, "รายการนี้ถูกจัดการไปแล้ว", true);
  const now = new Date().toISOString();
  // claim the request first, so two admins can't both decide it
  const { data: took } = await db.from("gym_bank_requests").update({ status: outcome, note: note || null, decided_by: admin.id, decided_at: now }).eq("id", id).eq("status", "pending").select("id");
  if (!took?.length) done(back, "รายการนี้ถูกจัดการไปแล้ว", true);
  if (outcome === "approved") {
    const { error } = await db.from("gym_bank_accounts").upsert({
      gym_id: r.gym_id, bank_code: r.bank_code, account_last4: r.account_last4, holder_name: r.holder_name,
      account_enc: r.account_enc, updated_by: r.requested_by, updated_at: now,
    });
    if (error) {
      await db.from("gym_bank_requests").update({ status: "pending", note: null, decided_by: null, decided_at: null }).eq("id", id);
      done(back, "บันทึกบัญชีไม่สำเร็จ ลองอีกครั้ง", true);
    }
  }
  await audit(db, admin.id, `gym_bank_${outcome}`, "gym", r.gym_id as string, { request: id, last4: r.account_last4, note: note || undefined });
  const { data: owners } = await db.from("gym_staff").select("profile_id").eq("gym_id", r.gym_id).eq("role", "owner");
  notify(...(owners ?? []).map((o) => ({
    userId: o.profile_id as string, kind: "gym_bank", link: "/gym/money", key: `gym-bank:${id}`,
    title: outcome === "approved" ? "อนุมัติบัญชีรับเงินของยิมแล้ว" : "บัญชีรับเงินของยิมยังไม่ผ่านการตรวจ",
    body: outcome === "approved" ? `การถอนครั้งต่อไปเข้าบัญชี ···${r.account_last4}` : note,
  })));
  revalidatePath("/admin", "layout");
  revalidatePath("/gym/money");
  done(back, outcome === "approved" ? "อนุมัติบัญชีของยิมแล้ว การถอนครั้งต่อไปเข้าบัญชีนี้" : "ส่งเหตุผลให้ยิมแล้ว");
}
