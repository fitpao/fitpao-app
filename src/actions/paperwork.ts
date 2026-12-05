"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, requireRole } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { canCheckIn } from "@/lib/onsite";
import { HEALTH_COLS, healthState, type HealthRow } from "@/lib/health-check";
import { notify, whenText } from "@/lib/notify-onsite";
import { cleanStrokes, signMode } from "@/lib/signature";
import { asksClientSign, inAppForm, parseAnswers, signOnly, trainerSigns } from "@/lib/client-forms";
import { cleanTaxId, parseItems, receiptTotals } from "@/lib/trainer-receipt";
import { todayISO, addDays } from "@/lib/dates";

/**
 * Paperwork between a trainer and their clients (README 6.67): signing for a ที่ยิม session, forms sent to fill in the
 * app, and the trainer's own receipts. Everything is written with the server key after the checks here (the tables are
 * read-only from the browser), and every write is about the signed-in person's own clients.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NONE = "00000000-0000-0000-0000-000000000000";
const id = (v: FormDataEntryValue | null) => (UUID.test(String(v ?? "")) ? String(v) : NONE);
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);
function back(path: string, message: string, isError = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const NOT_READY = "ระบบเอกสารยังไม่พร้อม (แอดมินต้องรันไฟล์ SQL 20261219000000_trainer_paperwork.sql ก่อน)";
const missing = (e: { message?: string; code?: string } | null) => !!e && (e.code === "42P01" || e.code === "42703" || /does not exist|schema cache/.test(e.message ?? ""));

/** a client or trainer acting, with the usual account checks (these actions use the server key) */
async function party() {
  const me = await getCurrentProfile();
  if (!me || (me.role !== "client" && me.role !== "trainer")) redirect("/login");
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  return me as typeof me & { role: "client" | "trainer" };
}
async function wasClientOf(trainerId: string, clientId: string) {
  const { data, error } = await createAdminClient().rpc("was_client_of", { p_trainer: trainerId, p_client: clientId });
  if (missing(error)) return null;
  return data === true;
}

// ================================================================ signing for a ที่ยิม session
/**
 * The client signs for the session: on the trainer's phone (handed over after the session) or on their own. While the
 * session is still booked, signing is the check-in (one session of the pack is used, exactly as the QR does); after a
 * QR check-in it's the sign-off. Once per session.
 */
export async function signSession(formData: FormData) {
  const me = await party();
  const home = me.role === "trainer" ? "/trainer/onsite" : "/client/onsite";
  const sid = id(formData.get("session_id"));
  const page = me.role === "trainer" ? `/trainer/onsite/sign/${sid}` : `/client/onsite/sign/${sid}`;
  const db = createAdminClient();
  const { data: s, error } = await db.from("onsite_sessions").select("id, client_id, trainer_id, starts_at, status, signed_at").eq("id", sid).maybeSingle();
  if (missing(error)) back(home, NOT_READY, true);
  if (!s || (me.role === "trainer" ? s.trainer_id : s.client_id) !== me.id) back(home, "ทำรายการนี้ไม่ได้", true);
  const mode = signMode(s, Date.now(), canCheckIn);
  if (!mode) back(home, s.signed_at ? "นัดนี้ลงชื่อไปแล้ว" : "ลงชื่อได้ตั้งแต่ 30 นาทีก่อนนัด ถึง 24 ชั่วโมงหลังเวลานัด", true);
  const strokes = cleanStrokes(formData.get("strokes"));
  const name = text(formData.get("signer_name"), 120);
  if (!strokes) back(page, "ให้ลูกค้าเซ็นในกรอบก่อน (ลากเส้นให้เป็นลายเซ็น)", true);
  if (!name) back(page, "ใส่ชื่อผู้ลงชื่อ", true);
  if (formData.get("agree") !== "on") back(page, "ติ๊กยืนยันว่าได้รับการเทรนครั้งนี้", true);
  if (mode === "checkin") {
    // the same health rule as the QR check-in
    const { data: health } = await db.from("client_intakes").select(HEALTH_COLS).eq("client_id", s.client_id).maybeSingle();
    const hs = healthState(health as unknown as HealthRow | null);
    if (!hs.canTrain) back(home, `ยังเริ่มไม่ได้: ${hs.blocker}`, true);
  }
  const { error: e1 } = await db.from("signatures").insert({ subject: "session", subject_id: s.id, client_id: s.client_id, trainer_id: s.trainer_id, signer_name: name, strokes, device: me.role });
  if (e1) back(home, e1.code === "23505" ? "นัดนี้ลงชื่อไปแล้ว" : missing(e1) ? NOT_READY : "บันทึกลายเซ็นไม่สำเร็จ ลองอีกครั้ง", true);
  const now = new Date().toISOString();
  const patch = mode === "checkin" ? { status: "done", checked_in_at: now, checkin_code: null, checkin_expires: null, signed_at: now } : { signed_at: now };
  let q = db.from("onsite_sessions").update(patch).eq("id", s.id);
  q = mode === "checkin" ? q.eq("status", "booked") : q.is("signed_at", null);
  await q;
  // the client always hears about a signature made on the trainer's phone
  if (me.role === "trainer") notify({ userId: s.client_id, kind: "signed", title: "คุณลงชื่อรับการเทรนแล้ว", body: `${whenText(s.starts_at)} · ลงชื่อบนเครื่องของเทรนเนอร์${mode === "checkin" ? " นับเป็น 1 ครั้งของแพ็ก" : ""} ถ้าไม่ใช่คุณ แจ้งแอดมินในแอปได้`, link: "/client/onsite", key: `onsite-signed:${s.id}` });
  revalidatePath("/trainer/onsite", "layout");
  revalidatePath("/client/onsite");
  back(home, mode === "checkin" ? "ลูกค้าลงชื่อแล้ว เช็คอินเรียบร้อย" : "ลงชื่อรับการเทรนแล้ว");
}

// ================================================================ forms sent to clients
/** the trainer sends one of their forms to a client; sending an open one again just reminds them */
export async function sendClientForm(formData: FormData) {
  const me = await requireRole("trainer");
  const f = inAppForm(String(formData.get("form_key") ?? ""));
  const clientId = id(formData.get("client_id"));
  const from = f ? `/trainer/tools/forms/${f.key}` : "/trainer/tools";
  if (!f) back("/trainer/tools", "ไม่พบแบบฟอร์มนี้", true);
  if (clientId === NONE) back(from, "เลือกลูกค้าที่จะส่งให้", true);
  const ok = await wasClientOf(me.id, clientId);
  if (ok === null) back(from, NOT_READY, true);
  if (!ok) back(from, "ส่งได้เฉพาะลูกค้าของคุณ", true);
  const note = text(formData.get("note"), 300) || null;
  // the trainer's part (README 6.72): what the trainer fills before sending, and their signature where the paper has one;
  // a form with nothing for the client to write is read and signed
  const mine = parseAnswers(f, (n) => formData.getAll(n).map(String), "trainer");
  const tStrokes = cleanStrokes(formData.get("trainer_strokes"));
  if (trainerSigns(f) && !tStrokes) back(from, "ลงชื่อของคุณ (ผู้ฝึกสอน) ในกรอบก่อนส่ง", true);
  const needSign = formData.get("need_sign") === "on" || signOnly(f);
  const db = createAdminClient();
  const { data: open } = await db.from("client_forms").select("id").eq("trainer_id", me.id).eq("client_id", clientId).eq("form_key", f.key).eq("status", "sent").maybeSingle();
  let formId = open?.id as string | undefined;
  if (formId) {
    await db.from("client_forms").update({ sent_at: new Date().toISOString(), note, need_sign: needSign, answers: mine }).eq("id", formId);
  } else {
    const { data, error } = await db.from("client_forms").insert({ trainer_id: me.id, client_id: clientId, form_key: f.key, title: f.title, note, need_sign: needSign, answers: mine }).select("id").single();
    if (error || !data) back(from, missing(error) ? NOT_READY : "ส่งไม่สำเร็จ ลองอีกครั้ง", true);
    formId = data.id as string;
  }
  if (tStrokes) {
    const { error: es } = await db.from("signatures").upsert({ subject: "form_trainer", subject_id: formId, client_id: clientId, trainer_id: me.id, signer_name: me.full_name || "เทรนเนอร์", strokes: tStrokes, device: "trainer", signed_at: new Date().toISOString() }, { onConflict: "subject,subject_id" });
    if (es) back(from, missing(es) || es.code === "23514" ? NOT_READY : "บันทึกลายเซ็นไม่สำเร็จ ลองอีกครั้ง", true);
  }
  notify({ userId: clientId, kind: "form", title: `${me.full_name || "เทรนเนอร์"} ส่งแบบฟอร์มให้กรอก`, body: `${f.title}${note ? ` · ${note}` : ""}`, link: `/client/forms/${formId}`, key: `form:${formId}:${Date.now()}` });
  revalidatePath("/trainer/forms");
  revalidatePath("/client/forms");
  back("/trainer/forms", open ? "ส่งเตือนลูกค้าอีกครั้งแล้ว" : "ส่งให้ลูกค้าแล้ว ลูกค้าจะได้รับการแจ้งเตือนในแอป");
}

export async function cancelClientForm(formData: FormData) {
  const me = await requireRole("trainer");
  const fid = id(formData.get("form_id"));
  await createAdminClient().from("client_forms").update({ status: "canceled", canceled_at: new Date().toISOString() }).eq("id", fid).eq("trainer_id", me.id).eq("status", "sent");
  revalidatePath("/trainer/forms");
  revalidatePath("/client/forms");
  back("/trainer/forms", "ยกเลิกแล้ว");
}

/** the client fills in the form (in their app, or on the trainer's phone with the trainer), and signs if asked */
export async function submitClientForm(formData: FormData) {
  const me = await party();
  const fid = id(formData.get("form_id"));
  const db = createAdminClient();
  const { data: row, error } = await db.from("client_forms").select("id, trainer_id, client_id, form_key, title, need_sign, status, answers").eq("id", fid).maybeSingle();
  const list = me.role === "trainer" ? "/trainer/forms" : "/client/forms";
  if (missing(error)) back(list, NOT_READY, true);
  if (!row || (me.role === "trainer" ? row.trainer_id : row.client_id) !== me.id) back(list, "ไม่พบแบบฟอร์มนี้", true);
  if (row.status !== "sent") back(list, row.status === "done" ? "แบบฟอร์มนี้ส่งไปแล้ว" : "เทรนเนอร์ยกเลิกแบบฟอร์มนี้แล้ว", true);
  const page = me.role === "trainer" ? `/trainer/forms/${fid}/fill` : `/client/forms/${fid}`;
  const f = inAppForm(row.form_key);
  if (!f) back(list, "ไม่พบแบบฟอร์มนี้", true);
  // only the client's blanks; what the trainer filled before sending stays (README 6.72)
  const theirs = parseAnswers(f, (n) => formData.getAll(n).map(String), "client");
  const answers = { ...parseAnswers(f, (n) => { const v = (row.answers as Record<string, unknown> | null)?.[n.slice(2)]; return v == null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]; }, "trainer"), ...theirs };
  const strokes = cleanStrokes(formData.get("strokes"));
  const name = text(formData.get("signer_name"), 120);
  if ((row.need_sign || signOnly(f)) && (!strokes || !name)) back(page, "แบบฟอร์มนี้ขอให้ลงชื่อ: ใส่ชื่อและเซ็นในกรอบ", true);
  if (!Object.keys(theirs).length && !strokes) back(page, "ยังไม่ได้กรอกอะไรเลย", true);
  if (strokes && name) {
    const { error: e1 } = await db.from("signatures").insert({ subject: "form", subject_id: row.id, client_id: row.client_id, trainer_id: row.trainer_id, signer_name: name, strokes, device: me.role });
    if (e1 && e1.code !== "23505") back(page, "บันทึกลายเซ็นไม่สำเร็จ ลองอีกครั้ง", true);
  }
  const { error: e2 } = await db.from("client_forms").update({ status: "done", answers, filled_on: me.role, done_at: new Date().toISOString() }).eq("id", row.id).eq("status", "sent");
  if (e2) back(page, "ส่งไม่สำเร็จ ลองอีกครั้ง", true);
  if (me.role === "client") notify({ userId: row.trainer_id, kind: "form_done", title: `${me.full_name || "ลูกค้า"} กรอกแบบฟอร์มแล้ว`, body: `${row.title}${strokes ? " · ลงชื่อแล้ว" : ""}`, link: `/trainer/forms/${row.id}`, key: `form-done:${row.id}` });
  else notify({ userId: row.client_id, kind: "form_done", title: "กรอกแบบฟอร์มกับเทรนเนอร์แล้ว", body: `${row.title}${strokes ? " · ลงชื่อบนเครื่องของเทรนเนอร์" : ""} ดูได้ในแอป`, link: `/client/forms/${row.id}`, key: `form-done:${row.id}` });
  revalidatePath("/trainer/forms");
  revalidatePath("/client/forms");
  back(me.role === "trainer" ? `/trainer/forms/${row.id}` : list, "ส่งแบบฟอร์มแล้ว");
}

// ================================================================ the trainer's own receipts / tax invoices
export async function saveTaxProfile(formData: FormData) {
  const me = await requireRole("trainer");
  const P = "/trainer/receipts/settings";
  const legal_name = text(formData.get("legal_name"), 160);
  const address = text(formData.get("address"), 400);
  const rawTax = text(formData.get("tax_id"), 20);
  const tax_id = rawTax ? cleanTaxId(rawTax) : null;
  const vat_registered = formData.get("vat_registered") === "on";
  if (!legal_name || !address) back(P, "ใส่ชื่อและที่อยู่ที่จะพิมพ์บนใบเสร็จ", true);
  if (rawTax && !tax_id) back(P, "เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง (13 หลัก)", true);
  if (vat_registered && !tax_id) back(P, "จดทะเบียน VAT ต้องมีเลขประจำตัวผู้เสียภาษี", true);
  const { error } = await createAdminClient().from("trainer_tax_profiles").upsert({ trainer_id: me.id, legal_name, address, tax_id, branch: text(formData.get("branch"), 40) || null, vat_registered, updated_at: new Date().toISOString() });
  if (error) back(P, missing(error) ? NOT_READY : "บันทึกไม่สำเร็จ", true);
  revalidatePath("/trainer/receipts", "layout");
  back("/trainer/receipts/new", "บันทึกข้อมูลผู้ออกใบเสร็จแล้ว");
}

export async function issueReceipt(formData: FormData) {
  const me = await requireRole("trainer");
  const P = "/trainer/receipts/new";
  const db = createAdminClient();
  const { data: tp, error } = await db.from("trainer_tax_profiles").select("legal_name, address, tax_id, branch, vat_registered, sign_strokes").eq("trainer_id", me.id).maybeSingle();
  if (missing(error)) back(P, NOT_READY, true);
  if (!tp) back("/trainer/receipts/settings", "ใส่ข้อมูลผู้ออกใบเสร็จก่อน", true);
  // the "ผู้รับเงิน" signature (README 6.72): drawn now, or the saved one
  const drawnSign = cleanStrokes(formData.get("seller_strokes"));
  const sellerSign = drawnSign ?? (formData.get("use_saved_sign") === "on" ? cleanStrokes(tp.sign_strokes) : null);
  if (!sellerSign) back(P, "ลงชื่อผู้รับเงินในกรอบก่อนออกเอกสาร", true);
  const docType = formData.get("doc_type") === "tax_invoice" ? "tax_invoice" : "receipt";
  if (docType === "tax_invoice" && !tp.vat_registered) back(P, "ออกใบกำกับภาษีได้เมื่อจดทะเบียนภาษีมูลค่าเพิ่ม (VAT) แล้วเท่านั้น", true);
  const items = parseItems((k) => (formData.get(k) as string | null));
  if (!items) back(P, "ตรวจรายการ: ทุกแถวต้องมีรายละเอียดและราคามากกว่า 0", true);
  const clientRaw = String(formData.get("client_id") ?? "");
  const clientId = UUID.test(clientRaw) ? clientRaw : null;
  if (clientId && !(await wasClientOf(me.id, clientId))) back(P, "เลือกได้เฉพาะลูกค้าของคุณ", true);
  const buyer_name = text(formData.get("buyer_name"), 160);
  if (!buyer_name) back(P, "ใส่ชื่อผู้ซื้อ", true);
  const rawBuyerTax = text(formData.get("buyer_tax_id"), 20);
  const buyer_tax_id = rawBuyerTax ? cleanTaxId(rawBuyerTax) : null;
  if (rawBuyerTax && !buyer_tax_id) back(P, "เลขประจำตัวผู้เสียภาษีของผู้ซื้อไม่ถูกต้อง", true);
  const buyer_address = text(formData.get("buyer_address"), 400);
  if (docType === "tax_invoice" && !buyer_address) back(P, "ใบกำกับภาษีต้องมีที่อยู่ผู้ซื้อ", true);
  const today = todayISO();
  const issued = String(formData.get("issued_on") ?? today);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issued) || issued > today || issued < addDays(today, -30)) back(P, "วันที่ออกเอกสารย้อนหลังได้ไม่เกิน 30 วัน และไม่เป็นวันในอนาคต", true);
  const vatIncluded = formData.get("vat_included") !== "excluded";
  const t = receiptTotals(items, { vat: tp.vat_registered, vatIncluded });
  const paidBy = ["cash", "transfer", "card", "app", "other"].includes(String(formData.get("paid_by"))) ? String(formData.get("paid_by")) : "transfer";
  const seller: Record<string, string | boolean> = { name: tp.legal_name, address: tp.address, vat_registered: tp.vat_registered, phone: me.phone ?? "" };
  if (tp.tax_id) seller.tax_id = tp.tax_id;
  if (tp.branch) seller.branch = tp.branch;
  const { data: made, error: e2 } = await db.rpc("issue_trainer_receipt", {
    p_trainer: me.id, p_doc_type: docType, p_issued_on: issued,
    p_row: { client_id: clientId ?? "", seller, buyer_name, buyer_address, buyer_tax_id: buyer_tax_id ?? "", buyer_branch: text(formData.get("buyer_branch"), 40), items,
      subtotal_satang: t.subtotal, vat_bps: t.vatBps, vat_satang: t.vat, total_satang: t.total, vat_included: vatIncluded, paid_by: paidBy, note: text(formData.get("note"), 300) },
  });
  const row = (Array.isArray(made) ? made[0] : made) as { id: string; doc_no: string } | null;
  if (e2 || !row) back(P, missing(e2) ? NOT_READY : "ออกเอกสารไม่สำเร็จ ลองอีกครั้ง", true);
  await db.from("trainer_receipts").update({ seller_sign: sellerSign }).eq("id", row.id).eq("trainer_id", me.id);
  if (drawnSign && formData.get("save_sign") === "on") await db.from("trainer_tax_profiles").update({ sign_strokes: drawnSign }).eq("trainer_id", me.id);
  // issued for a client's request (README 6.71): the request is done, the client hears
  const reqId = String(formData.get("request_id") ?? "");
  if (UUID.test(reqId)) {
    const { data: rq } = await db.from("receipt_requests").update({ status: "done", receipt_id: row.id, decided_at: new Date().toISOString() }).eq("id", reqId).eq("trainer_id", me.id).eq("status", "pending").select("client_id");
    if (rq?.[0] && rq[0].client_id !== clientId) notify({ userId: rq[0].client_id as string, kind: "receipt", title: `${me.full_name || "เทรนเนอร์"} ออกเอกสารให้แล้ว`, body: `เลขที่ ${row.doc_no}`, link: `/receipts/trainer/${row.id}`, key: `trainer-receipt-req:${row.id}` });
  }
  // issued for one of the trainer's own packages (README 6.71): keep the link
  const packId = String(formData.get("own_pack_id") ?? "");
  if (UUID.test(packId)) await db.from("own_packs").update({ receipt_id: row.id }).eq("id", packId).eq("trainer_id", me.id);
  if (clientId) notify({ userId: clientId, kind: "receipt", title: `ได้รับ${docType === "tax_invoice" ? "ใบกำกับภาษี" : "ใบเสร็จ"}จาก ${me.full_name || "เทรนเนอร์"}`, body: `เลขที่ ${row.doc_no}`, link: `/receipts/trainer/${row.id}`, key: `trainer-receipt:${row.id}` });
  revalidatePath("/trainer/receipts");
  back(`/receipts/trainer/${row.id}`, `ออกเอกสารเลขที่ ${row.doc_no} แล้ว`);
}

/** a wrong receipt is cancelled, never deleted (numbers stay in order); then issue a new one */
export async function voidReceipt(formData: FormData) {
  const me = await requireRole("trainer");
  const rid = id(formData.get("receipt_id"));
  const reason = text(formData.get("reason"), 200);
  if (!reason) back(`/receipts/trainer/${rid}`, "ใส่เหตุผลที่ยกเลิก", true);
  await createAdminClient().from("trainer_receipts").update({ status: "void", void_reason: reason, voided_at: new Date().toISOString() }).eq("id", rid).eq("trainer_id", me.id).eq("status", "issued");
  revalidatePath("/trainer/receipts");
  back(`/receipts/trainer/${rid}`, "ยกเลิกเอกสารแล้ว ออกใบใหม่ได้ที่หน้าใบเสร็จ");
}

// ================================================================ a client asks for a receipt / tax invoice (README 6.71)
export async function requestReceipt(formData: FormData) {
  const me = await requireRole("client");
  const P = "/client/forms/request";
  const trainerId = id(formData.get("trainer_id"));
  const ok = await wasClientOf(trainerId, me.id);
  if (ok === null) back(P, NOT_READY, true);
  if (!ok) back(P, "เลือกเทรนเนอร์ของคุณ", true);
  const docType = formData.get("doc_type") === "receipt" ? "receipt" : "tax_invoice";
  const buyer_name = text(formData.get("buyer_name"), 160);
  const buyer_address = text(formData.get("buyer_address"), 400);
  const rawTax = text(formData.get("buyer_tax_id"), 20);
  const buyer_tax_id = rawTax ? cleanTaxId(rawTax) : null;
  const what = text(formData.get("what"), 200);
  const amountRaw = String(formData.get("amount") ?? "").replace(/,/g, "").trim();
  if (!buyer_name) back(P, "ใส่ชื่อผู้ซื้อ", true);
  if (rawTax && !buyer_tax_id) back(P, "เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง (13 หลัก)", true);
  if (docType === "tax_invoice" && (!buyer_tax_id || !buyer_address)) back(P, "ใบกำกับภาษีต้องมีที่อยู่และเลขประจำตัวผู้เสียภาษี", true);
  if (!what) back(P, "บอกว่าขอสำหรับรายการไหน", true);
  if (amountRaw && !/^\d+(\.\d{1,2})?$/.test(amountRaw)) back(P, "จำนวนเงินไม่ถูกต้อง", true);
  const db = createAdminClient();
  const { count } = await db.from("receipt_requests").select("id", { count: "exact", head: true }).eq("client_id", me.id).eq("status", "pending");
  if ((count ?? 0) >= 10) back(P, "มีคำขอรออยู่หลายรายการแล้ว รอเทรนเนอร์ออกให้ก่อน", true);
  const { error } = await db.from("receipt_requests").insert({ client_id: me.id, trainer_id: trainerId, doc_type: docType, buyer_name, buyer_address: buyer_address || null, buyer_tax_id, buyer_branch: text(formData.get("buyer_branch"), 40) || null, what, amount_satang: amountRaw ? Math.round(Number(amountRaw) * 100) : null });
  if (error) back(P, missing(error) ? NOT_READY : "ส่งคำขอไม่สำเร็จ ลองอีกครั้ง", true);
  notify({ userId: trainerId, kind: "receipt_request", title: `${me.full_name || "ลูกค้า"} ขอ${docType === "tax_invoice" ? "ใบกำกับภาษี" : "ใบเสร็จ"}`, body: what, link: "/trainer/receipts", key: `receipt-req:${me.id}:${Date.now()}` });
  revalidatePath("/client/forms");
  back("/client/forms", "ส่งคำขอให้เทรนเนอร์แล้ว ออกเสร็จจะแจ้งเตือนในแอป");
}

export async function declineReceiptRequest(formData: FormData) {
  const me = await requireRole("trainer");
  const rid = id(formData.get("request_id"));
  const reason = text(formData.get("reason"), 200);
  if (!reason) back("/trainer/receipts", "บอกเหตุผลให้ลูกค้าทราบ", true);
  const { data } = await createAdminClient().from("receipt_requests").update({ status: "declined", reason, decided_at: new Date().toISOString() }).eq("id", rid).eq("trainer_id", me.id).eq("status", "pending").select("client_id, doc_type");
  if (data?.[0]) notify({ userId: data[0].client_id as string, kind: "receipt_request", title: `เทรนเนอร์ออก${data[0].doc_type === "tax_invoice" ? "ใบกำกับภาษี" : "ใบเสร็จ"}ให้ไม่ได้`, body: reason, link: "/client/forms", key: `receipt-req-no:${rid}` });
  revalidatePath("/trainer/receipts");
  back("/trainer/receipts", "แจ้งลูกค้าแล้ว");
}
