"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentProfile, requireRole } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { audit, requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify, whenText } from "@/lib/notify-onsite";
import { kindsOn, providerFull, unbilled } from "@/lib/wellness-data";
import { formatTHB } from "@/lib/format";
import { formatThaiDate } from "@/lib/dates";
import { ANSWER, cancelStatus, DUE_DAYS, isMonth, KIND, monthTh, readAnswer, readHours, readProvider, readReferral, readService, type WKind } from "@/lib/wellness";

/**
 * เฟส 4 Wellness (README 6.46). Clients book and cancel; the provider's account closes visits and answers referrals;
 * trainers send clients on (ส่งต่อ) with the client's consent; the team adds and edits everything at หลังบ้าน → Wellness.
 * Every write goes through the server key after these checks; the database rules (book_wellness, the column checks)
 * have the last word.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const go = (to: string, msg: string, err = false): never => redirect(`${to}${to.includes("?") ? "&" : "?"}${err ? "error" : "ok"}=${encodeURIComponent(msg)}`);
const dbMsg = (e: { message?: string } | null) => (e?.message ?? "บันทึกไม่สำเร็จ").replace(/^.*?: /, "").slice(0, 160);
const MISSING = "ยังไม่ได้รัน SQL 20261210000000_wellness.sql";
const C = "/client/wellness";
const PV = "/provider";

// ================================================================ the client
export async function wellnessBook(formData: FormData) {
  const me = await requireRole("client");
  const serviceId = String(formData.get("service_id") ?? "");
  const start = Number(formData.get("start"));
  const back = `${C}/${String(formData.get("provider_id") ?? "")}`;
  if (!UUID.test(serviceId) || !Number.isFinite(start)) go(back, "เลือกบริการและเวลาก่อน", true);
  const db = createAdminClient();
  const { data: s } = await db.from("wellness_services").select("provider_id, name").eq("id", serviceId).maybeSingle();
  const full = s ? await providerFull(s.provider_id as string) : null;
  if (!full || !(await kindsOn()).includes(full.p.kind)) go(C, "บริการนี้ยังจองไม่ได้", true);
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  const share = formData.get("share_health") === "on" && KIND[full!.p.kind].health;
  const { data: id, error } = await db.rpc("book_wellness", { p_service: serviceId, p_start: new Date(start).toISOString(), p_client: me.id, p_note: note, p_share: share });
  if (error) go(back, dbMsg(error), true);
  const when = whenText(new Date(start).toISOString());
  if (full!.p.owner_id) notify({ userId: full!.p.owner_id, kind: "wellness", title: `นัดใหม่: ${s!.name}`, body: `${me.full_name} · ${when}${note ? ` · “${note.slice(0, 80)}”` : ""}${share ? " · แชร์ประวัติสุขภาพ" : ""}`, link: PV, key: `w-book:${id}` });
  revalidatePath(C);
  go(C, `นัดแล้ว ${when} ที่ ${full!.p.name} · จ่ายที่ร้าน`);
}

export async function wellnessCancel(formData: FormData) {
  const me = await requireRole("client");
  const id = String(formData.get("booking_id") ?? "");
  const db = createAdminClient();
  const { data: b } = await db.from("wellness_bookings").select("id, client_id, provider_id, starts_at, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!b || b.client_id !== me.id || b.status !== "booked") go(C, "ยกเลิกนัดนี้ไม่ได้", true);
  const status = cancelStatus(b!.starts_at as string, Date.now(), true);
  await db.from("wellness_bookings").update({ status, canceled_by: me.id, closed_at: new Date().toISOString() }).eq("id", id).eq("status", "booked");
  const { data: p } = await db.from("wellness_providers").select("owner_id").eq("id", b!.provider_id).maybeSingle();
  if (p?.owner_id) notify({ userId: p.owner_id as string, kind: "wellness", title: "ลูกค้ายกเลิกนัด", body: `${me.full_name} · ${whenText(b!.starts_at as string)}${status === "late_cancel" ? " (กระชั้น ไม่ถึง 12 ชม.)" : ""}`, link: PV, key: `w-cancel:${id}` });
  revalidatePath(C);
  go(C, status === "late_cancel" ? "ยกเลิกแล้ว (ไม่ถึง 12 ชม. ก่อนนัด ร้านอาจคิดค่าบริการตามที่ตกลง)" : "ยกเลิกแล้ว");
}

/** the client agrees (or not) to the trainer's referral, and whether their health answers go along */
export async function wellnessReferralConsent(formData: FormData) {
  const me = await requireRole("client");
  const id = String(formData.get("referral_id") ?? "");
  const agree = formData.get("agree") === "1";
  const db = createAdminClient();
  const { data: r } = await db.from("wellness_referrals").select("id, client_id, from_id, provider_id, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!r || r.client_id !== me.id || r.status !== "asked") go(C, "คำแนะนำนี้ตอบไปแล้ว", true);
  const share = agree && formData.get("share_health") === "on";
  const { error } = await db.from("wellness_referrals").update({ status: agree ? "sent" : "declined", share_health: share, decided_at: new Date().toISOString() }).eq("id", id).eq("status", "asked");
  if (error) go(C, dbMsg(error), true);
  const { data: p } = await db.from("wellness_providers").select("name, owner_id").eq("id", r!.provider_id).maybeSingle();
  notify({ userId: r!.from_id as string, kind: "wellness", title: agree ? `${me.full_name} ยินยอมให้ส่งต่อ` : `${me.full_name} ยังไม่ต้องการส่งต่อ`, body: p ? `ไปที่ ${p.name}` : undefined, link: `/trainer/onsite/clients/${me.id}`, key: `w-ref-c:${id}` });
  if (agree && p?.owner_id) notify({ userId: p.owner_id as string, kind: "wellness", title: "มีเทรนเนอร์ส่งลูกค้ามาให้", body: `${me.full_name}${share ? " · แชร์ประวัติสุขภาพ" : ""}`, link: PV, key: `w-ref-p:${id}` });
  revalidatePath(C);
  go(C, agree ? "ส่งต่อแล้ว จองนัดกับผู้ให้บริการได้เลย" : "รับทราบ ไม่ส่งต่อ");
}

// ================================================================ the trainer
/** a trainer sends one of their clients (online or at the gym) to a provider; the client agrees first */
export async function trainerRefer(formData: FormData) {
  const me = await requireRole("trainer");
  const clientId = String(formData.get("client_id") ?? "");
  const providerId = String(formData.get("provider_id") ?? "");
  const back = String(formData.get("back") ?? "/trainer");
  const path = /^\/trainer\/[\w/-]*$/.test(back) ? back : "/trainer";
  if (!UUID.test(clientId) || !UUID.test(providerId)) go(path, "เลือกผู้ให้บริการก่อน", true);
  const { r, error } = readReferral((k) => (formData.has(k) ? String(formData.get(k)) : null));
  if (error) go(path, error, true);
  const db = createAdminClient();
  const [{ data: rel }, { data: pack }] = await Promise.all([
    db.from("coaching_relationships").select("id").eq("trainer_id", me.id).eq("client_id", clientId).eq("status", "active").limit(1),
    db.from("session_packs").select("id").eq("trainer_id", me.id).eq("client_id", clientId).eq("status", "paid").limit(1),
  ]);
  if (!rel?.length && !pack?.length) go(path, "ส่งต่อได้เฉพาะลูกค้าของคุณ", true);
  const full = await providerFull(providerId);
  if (!full || !(await kindsOn()).includes(full.p.kind) || full.p.status !== "active") go(path, "ผู้ให้บริการนี้ยังไม่เปิดรับ", true);
  const { data: row, error: e } = await db.from("wellness_referrals").insert({ client_id: clientId, from_id: me.id, provider_id: providerId, reason: r!.reason, share_health: r!.share_health && KIND[full!.p.kind].health }).select("id").single();
  if (e) go(path, /one_open/.test(e.message) ? "ส่งต่อลูกค้าคนนี้ไปที่นี่แล้ว รอคำตอบอยู่" : dbMsg(e), true);
  notify({ userId: clientId, kind: "wellness", title: `${me.full_name} แนะนำให้พบ${KIND[full!.p.kind].who}`, body: `${full!.p.name} · “${r!.reason.slice(0, 90)}” กดยินยอมก่อนส่งต่อ`, link: C, key: `w-ref:${row!.id}` });
  revalidatePath(path);
  go(path, "ส่งต่อแล้ว รอลูกค้ายินยอม");
}

// ================================================================ the provider's account
async function owned(providerId: string) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login?next=/provider");
  // the same gates as the /provider pages: a suspended account or one with terms to accept does nothing here either
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  const { data: p } = await createAdminClient().from("wellness_providers").select("id, name, owner_id").eq("id", providerId).maybeSingle();
  if (!p || p.owner_id !== me.id) go(PV, "ไม่ใช่ร้านของคุณ", true);
  return { me, p: p! as { id: string; name: string; owner_id: string } };
}

/** after the visit: it took place (advice the client reads, the provider's own record) or the client didn't come */
export async function providerClose(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const outcome = formData.get("outcome") === "no_show" ? "no_show" : "done";
  const db = createAdminClient();
  const { data: b } = await db.from("wellness_bookings").select("id, provider_id, client_id, status, starts_at").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!b) go(PV, "ไม่พบนัดนี้", true);
  const { p } = await owned(b!.provider_id as string);
  if (b!.status !== "booked") go(PV, "นัดนี้ปิดไปแล้ว", true);
  if (Date.parse(b!.starts_at as string) > Date.now() + 30 * 60_000) go(PV, "ปิดนัดได้เมื่อถึงเวลานัดแล้ว", true);
  const note = String(formData.get("provider_note") ?? "").trim().slice(0, 1000) || null;
  const priv = String(formData.get("private_note") ?? "").trim().slice(0, 2000) || null;
  const { error } = await db.from("wellness_bookings").update({ status: outcome, provider_note: outcome === "done" ? note : null, private_note: priv, closed_at: new Date().toISOString() }).eq("id", id).eq("status", "booked");
  if (error) go(PV, dbMsg(error), true);
  if (outcome === "done") notify({ userId: b!.client_id as string, kind: "wellness", title: `${p.name}: บันทึกหลังรับบริการ`, body: note ? note.slice(0, 160) : "ขอบคุณที่ใช้บริการ", link: C, key: `w-done:${id}` });
  revalidatePath(PV);
  go(PV, outcome === "done" ? "บันทึกว่าเสร็จแล้ว ลูกค้าเห็นคำแนะนำ" : "บันทึกว่าลูกค้าไม่มา");
}

/** the provider updates only their own record later (what the client reads stays as sent) */
export async function providerPrivateNote(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const db = createAdminClient();
  const { data: b } = await db.from("wellness_bookings").select("provider_id").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!b) go(PV, "ไม่พบนัดนี้", true);
  await owned(b!.provider_id as string);
  await db.from("wellness_bookings").update({ private_note: String(formData.get("private_note") ?? "").trim().slice(0, 2000) || null }).eq("id", id);
  revalidatePath(PV);
  go(PV, "บันทึกแล้ว (เห็นเฉพาะคุณ)");
}

export async function providerCancel(formData: FormData) {
  const id = String(formData.get("booking_id") ?? "");
  const db = createAdminClient();
  const { data: b } = await db.from("wellness_bookings").select("id, provider_id, client_id, status, starts_at").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!b) go(PV, "ไม่พบนัดนี้", true);
  const { me, p } = await owned(b!.provider_id as string);
  if (b!.status !== "booked") go(PV, "นัดนี้ปิดไปแล้ว", true);
  await db.from("wellness_bookings").update({ status: "canceled", canceled_by: me.id, closed_at: new Date().toISOString() }).eq("id", id).eq("status", "booked");
  notify({ userId: b!.client_id as string, kind: "wellness", title: `${p.name} ยกเลิกนัด`, body: `${whenText(b!.starts_at as string)} · จองเวลาใหม่ได้ในแอป ขออภัยในความไม่สะดวก`, link: C, key: `w-pcancel:${id}` });
  revalidatePath(PV);
  go(PV, "ยกเลิกนัดแล้ว แจ้งลูกค้าแล้ว");
}

/** the provider tells the trainer how the client may train (and the client sees it too) */
export async function providerAnswerReferral(formData: FormData) {
  const id = String(formData.get("referral_id") ?? "");
  const db = createAdminClient();
  const { data: r } = await db.from("wellness_referrals").select("id, client_id, from_id, provider_id, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!r) go(PV, "ไม่พบการส่งต่อนี้", true);
  const { me, p } = await owned(r!.provider_id as string);
  if (r!.status !== "sent" && r!.status !== "answered") go(PV, "ตอบไม่ได้ (ลูกค้ายังไม่ยินยอม หรือปิดแล้ว)", true);
  const { a, error } = readAnswer((k) => (formData.has(k) ? String(formData.get(k)) : null));
  if (error) go(PV, error, true);
  const { error: e } = await db.from("wellness_referrals").update({ status: "answered", answer: a!.status, answer_note: a!.note || null, answer_until: a!.until, answered_by: me.id, answered_at: new Date().toISOString() }).eq("id", id);
  if (e) go(PV, dbMsg(e), true);
  const body = `${ANSWER[a!.status]}${a!.note ? ` · ${a!.note.slice(0, 120)}` : ""}${a!.until ? ` · ถึง ${a!.until}` : ""}`;
  notify(
    { userId: r!.from_id as string, kind: "wellness", title: `${p.name} ตอบเรื่องลูกค้าที่ส่งต่อ`, body, link: `/trainer/onsite/clients/${r!.client_id}`, key: `w-ans-t:${id}:${Date.now()}` },
    { userId: r!.client_id as string, kind: "wellness", title: `${p.name} แจ้งผลถึงเทรนเนอร์ของคุณ`, body, link: C, key: `w-ans-c:${id}:${Date.now()}` },
  );
  revalidatePath(PV);
  go(PV, "ส่งผลให้เทรนเนอร์แล้ว");
}

// ================================================================ หลังบ้าน → Wellness
const A = "/admin/wellness";
const edit = (id: string) => `${A}/${id}`;

export async function adminWellnessCreate(formData: FormData) {
  const { admin } = await requireAdmin();
  const kind = String(formData.get("kind") ?? "") as WKind;
  const name = String(formData.get("name") ?? "").trim();
  if (!KIND[kind]) go(A, "เลือกประเภท", true);
  if (!name || name.length > 80) go(A, "ใส่ชื่อ (ไม่เกิน 80 ตัวอักษร)", true);
  const venues = { physio: ["clinic"], diet: ["clinic"], massage: ["shop"], yoga: ["studio"] }[kind];
  const { data, error } = await createAdminClient().from("wellness_providers").insert({ kind, name, venues, fee_pct: KIND[kind].fee, status: "draft", created_by: admin.id }).select("id").single();
  if (error) go(A, /relation|does not exist/.test(error.message) ? MISSING : dbMsg(error), true);
  await audit(createAdminClient(), admin.id, "wellness_add", "wellness", data!.id, { name, kind });
  go(edit(data!.id), "เพิ่มแล้ว กรอกข้อมูล บริการ และเวลาเปิดต่อ");
}

export async function adminWellnessSave(formData: FormData) {
  const { admin } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) go(A, "ไม่พบผู้ให้บริการ", true);
  const { p, error } = readProvider((k) => (formData.has(k) ? String(formData.get(k)) : null), (k) => formData.getAll(k).map(String));
  if (error) go(edit(id), error, true);
  const db = createAdminClient();
  // the owner's account, by e-mail (empty: none)
  const email = String(formData.get("owner_email") ?? "").trim().toLowerCase();
  let owner: string | null = null;
  if (email) {
    const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    owner = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
    if (!owner) go(edit(id), "ไม่พบบัญชีอีเมลนี้ ให้เจ้าของสมัครบัญชีฟิตเป้าก่อน", true);
  }
  const { data: before } = await db.from("wellness_providers").select("licence_no, licence_expires, kind, licence_verified_at").eq("id", id).maybeSingle();
  if (!before) go(A, "ไม่พบผู้ให้บริการ", true);
  // ticked "checked the licence": keep the old check while the number, date and kind stay the same; else check now
  const same = before!.licence_no === (p!.licence_no || null) && before!.licence_expires === p!.licence_expires && before!.kind === p!.kind;
  const ticked = formData.get("licence_verified") === "on" && !!p!.licence_no;
  const licence = !ticked ? { licence_verified_at: null, licence_verified_by: null } : same && before!.licence_verified_at ? {} : { licence_verified_at: new Date().toISOString(), licence_verified_by: admin.id };
  const { error: e } = await db.from("wellness_providers").update({ ...p!, licence_no: p!.licence_no || null, owner_id: owner, updated_at: new Date().toISOString(), ...licence }).eq("id", id);
  if (e) go(edit(id), /kind_venues/.test(e.message) ? "สถานที่ไม่ตรงกับประเภท (นวดได้เฉพาะที่ร้าน)" : dbMsg(e), true);
  await audit(db, admin.id, "wellness_edit", "wellness", id, { name: p!.name, status: p!.status, fee_pct: p!.fee_pct, owner: owner ? "set" : "none", licence: ticked ? "verified" : "not" });
  revalidatePath(A);
  revalidatePath(edit(id));
  go(edit(id), "บันทึกแล้ว");
}

export async function adminWellnessService(formData: FormData) {
  const { admin } = await requireAdmin();
  const providerId = String(formData.get("provider_id") ?? "");
  const id = String(formData.get("service_id") ?? "");
  const db = createAdminClient();
  if (formData.get("toggle") === "1" && UUID.test(id)) {
    const { data: s } = await db.from("wellness_services").select("active").eq("id", id).maybeSingle();
    await db.from("wellness_services").update({ active: !s?.active }).eq("id", id).eq("provider_id", providerId);
    await audit(db, admin.id, "wellness_service", "wellness", providerId, { service: id, active: !s?.active });
    go(edit(providerId), s?.active ? "ปิดจองบริการนี้แล้ว" : "เปิดจองบริการนี้แล้ว");
  }
  const { s, error } = readService((k) => (formData.has(k) ? String(formData.get(k)) : null));
  if (error) go(edit(providerId), error, true);
  const { error: e } = UUID.test(id)
    ? await db.from("wellness_services").update(s!).eq("id", id).eq("provider_id", providerId)
    : await db.from("wellness_services").insert({ ...s!, provider_id: providerId });
  if (e) go(edit(providerId), dbMsg(e), true);
  await audit(db, admin.id, "wellness_service", "wellness", providerId, { name: s!.name, price: s!.price_satang, minutes: s!.minutes });
  go(edit(providerId), UUID.test(id) ? "แก้บริการแล้ว (นัดที่จองแล้วใช้ราคาเดิม)" : "เพิ่มบริการแล้ว");
}

export async function adminWellnessHours(formData: FormData) {
  const { admin } = await requireAdmin();
  const providerId = String(formData.get("provider_id") ?? "");
  const db = createAdminClient();
  const del = String(formData.get("delete_id") ?? "");
  if (UUID.test(del)) {
    await db.from("wellness_hours").delete().eq("id", del).eq("provider_id", providerId);
    go(edit(providerId), "ลบเวลาแล้ว");
  }
  const { h, error } = readHours((k) => (formData.has(k) ? String(formData.get(k)) : null));
  if (error) go(edit(providerId), error, true);
  const { error: e } = await db.from("wellness_hours").insert({ ...h!, provider_id: providerId });
  if (e) go(edit(providerId), dbMsg(e), true);
  await audit(db, admin.id, "wellness_hours", "wellness", providerId, { dow: h!.dow, start: h!.start_min, end: h!.end_min });
  go(edit(providerId), "เพิ่มเวลาเปิดแล้ว");
}

/** the team closes or cancels a booking (a provider without an account, or a dispute) */
export async function adminWellnessBooking(formData: FormData) {
  const { admin } = await requireAdmin();
  const id = String(formData.get("booking_id") ?? "");
  const providerId = String(formData.get("provider_id") ?? "");
  const to = String(formData.get("to") ?? "");
  if (!["done", "no_show", "canceled"].includes(to) || !UUID.test(id)) go(edit(providerId), "ไม่ถูกต้อง", true);
  const db = createAdminClient();
  const { data: b } = await db.from("wellness_bookings").select("client_id, starts_at, status").eq("id", id).maybeSingle();
  if (!b || b.status !== "booked") go(edit(providerId), "นัดนี้ปิดไปแล้ว", true);
  await db.from("wellness_bookings").update({ status: to, closed_at: new Date().toISOString(), ...(to === "canceled" ? { canceled_by: admin.id } : {}) }).eq("id", id).eq("status", "booked");
  await audit(db, admin.id, "wellness_booking", "wellness", providerId, { booking: id, to });
  if (to === "canceled") notify({ userId: b!.client_id as string, kind: "wellness", title: "นัด Wellness ถูกยกเลิก", body: `${whenText(b!.starts_at as string)} · ทีมงานฟิตเป้ายกเลิกให้ จองเวลาใหม่ได้ในแอป`, link: C, key: `w-acancel:${id}` });
  go(edit(providerId), to === "canceled" ? "ยกเลิกแล้ว แจ้งลูกค้าแล้ว" : "ปิดนัดแล้ว");
}

// ================================================================ หลังบ้าน → Wellness → วางบิล (README 6.47)
const BILL = "/admin/wellness/billing";

/** issue the month's invoice for one shop, or for every shop with visits to bill */
export async function adminWellnessIssue(formData: FormData) {
  const { admin } = await requireAdmin();
  const month = String(formData.get("month") ?? "");
  const back = `${BILL}?month=${month}`;
  if (!isMonth(month)) go(BILL, "เลือกเดือน", true);
  const due = Number(formData.get("due_days") ?? DUE_DAYS);
  const one = String(formData.get("provider_id") ?? "");
  const db = createAdminClient();
  const todo = UUID.test(one) ? [one] : [...((await unbilled(month)) ?? new Map()).keys()];
  if (!todo.length) go(back, "ไม่มีร้านที่ต้องวางบิลเดือนนี้", true);
  let made = 0;
  const errors: string[] = [];
  for (const pid of todo) {
    const { data: id, error } = await db.rpc("issue_wellness_invoice", { p_provider: pid, p_month: `${month}-01`, p_by: admin.id, p_due_days: Number.isInteger(due) ? due : DUE_DAYS });
    if (error) { errors.push(dbMsg(error)); continue; }
    made++;
    const { data: inv } = await db.from("wellness_invoices").select("no, fee_satang, due_on, visits").eq("id", id as string).maybeSingle();
    const { data: p } = await db.from("wellness_providers").select("name, owner_id").eq("id", pid).maybeSingle();
    await audit(db, admin.id, "wellness_invoice", "wellness", pid, { name: p?.name, no: inv?.no, fee: Number(inv?.fee_satang ?? 0), visits: inv?.visits });
    if (p?.owner_id && inv) notify({ userId: p.owner_id as string, kind: "wellness", title: `ใบแจ้งหนี้ ${inv.no}: ค่าธรรมเนียม${monthTh(month)}`, body: `${inv.visits} นัด · ${formatTHB(Number(inv.fee_satang))} · ชำระภายใน ${formatThaiDate(inv.due_on as string)}`, link: `/provider/invoice/${id}`, key: `w-inv:${id}` });
  }
  revalidatePath(BILL);
  if (!made) go(back, errors[0] ?? "ออกใบแจ้งหนี้ไม่สำเร็จ", true);
  go(back, `ออกใบแจ้งหนี้แล้ว ${made} ร้าน${errors.length ? ` (ไม่สำเร็จ ${errors.length}: ${errors[0]})` : ""} แจ้งร้านที่มีบัญชีแล้ว`);
}

/** the shop paid (a transfer the team checked): record when and the reference */
export async function adminWellnessPaid(formData: FormData) {
  const { admin } = await requireAdmin();
  const id = String(formData.get("invoice_id") ?? "");
  const back = backOf(formData);
  const ref = String(formData.get("paid_ref") ?? "").trim().slice(0, 100);
  const on = String(formData.get("paid_on") ?? "");
  if (!UUID.test(id)) go(back, "ไม่พบใบแจ้งหนี้", true);
  if (ref.length < 3) go(back, "ใส่เลขอ้างอิงการโอน (เช่น ธนาคาร + 4 ตัวท้าย)", true);
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(on) ? `${on}T12:00:00+07:00` : new Date().toISOString();
  const db = createAdminClient();
  const { data, error } = await db.from("wellness_invoices").update({ status: "paid", paid_at: paidAt, paid_ref: ref }).eq("id", id).eq("status", "issued").select("no, provider_id, fee_satang");
  if (error || !data?.length) go(back, error ? dbMsg(error) : "บันทึกได้เฉพาะใบที่รอชำระ", true);
  const inv = data![0];
  await audit(db, admin.id, "wellness_paid", "wellness", inv.provider_id as string, { no: inv.no, fee: Number(inv.fee_satang), ref });
  const { data: p } = await db.from("wellness_providers").select("owner_id").eq("id", inv.provider_id).maybeSingle();
  if (p?.owner_id) notify({ userId: p.owner_id as string, kind: "wellness", title: `ได้รับชำระ ${inv.no} แล้ว`, body: `${formatTHB(Number(inv.fee_satang))} · ขอบคุณค่ะ`, link: `/provider/invoice/${id}`, key: `w-paid:${id}` });
  revalidatePath(BILL);
  go(back, `บันทึกชำระ ${inv.no} แล้ว`);
}

/** void an unpaid invoice: its visits go back to unbilled (fix, then issue again) */
export async function adminWellnessVoid(formData: FormData) {
  const { admin } = await requireAdmin();
  const id = String(formData.get("invoice_id") ?? "");
  const back = backOf(formData);
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  if (!UUID.test(id)) go(back, "ไม่พบใบแจ้งหนี้", true);
  if (reason.length < 3) go(back, "ใส่เหตุผลที่ยกเลิก", true);
  const db = createAdminClient();
  const { data: inv } = await db.from("wellness_invoices").select("no, provider_id").eq("id", id).maybeSingle();
  const { error } = await db.rpc("void_wellness_invoice", { p_invoice: id, p_reason: reason });
  if (error) go(back, dbMsg(error), true);
  await audit(db, admin.id, "wellness_void", "wellness", (inv?.provider_id as string) ?? null, { no: inv?.no, reason });
  const { data: p } = inv ? await db.from("wellness_providers").select("owner_id").eq("id", inv.provider_id).maybeSingle() : { data: null };
  if (p?.owner_id) notify({ userId: p.owner_id as string, kind: "wellness", title: `ยกเลิกใบแจ้งหนี้ ${inv?.no}`, body: `${reason} · ทีมงานจะออกใบใหม่ให้`, link: "/provider/history", key: `w-void:${id}` });
  revalidatePath(BILL);
  go(back, `ยกเลิก ${inv?.no ?? "ใบแจ้งหนี้"} แล้ว นัดกลับไปรอวางบิล`);
}

const backOf = (formData: FormData) => {
  const b = String(formData.get("back") ?? BILL);
  return /^\/admin\/wellness(\/[\w-]+)*(\?month=\d{4}-\d{2})?$/.test(b) ? b : BILL;
};
