"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { addDays, todayISO } from "@/lib/dates";
import { getPricing } from "@/lib/pricing-data";
import { packExpiry, refundableLeft, refundAmount, USES_SESSION } from "@/lib/onsite";
import { notify, sessionParties, whenText } from "@/lib/notify-onsite";

const BACK = "/admin/onsite";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** the identity check: the admin looked at the ID card and selfie (each look is audited on the page) */
export async function adminReviewId(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "trainer_id");
  const outcome = str(formData, "outcome");
  const note = str(formData, "note").slice(0, 300);
  if (!UUID.test(id) || !["verified", "rejected"].includes(outcome)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  if (outcome === "rejected" && !note) done(BACK, "ใส่เหตุผลให้เทรนเนอร์รู้ว่าต้องแก้อะไร", true);
  const { data, error } = await db.from("onsite_profiles").update({ id_status: outcome, id_note: note || null, id_checked_at: new Date().toISOString(), id_checked_by: admin.id }).eq("trainer_id", id).eq("id_status", "pending").select("id_files").maybeSingle();
  if (error || !data) done(BACK, "รายการนี้ถูกจัดการไปแล้ว", true);
  // once checked the photos are no longer needed: delete them (PDPA: keep only what is needed)
  if (outcome === "verified" && data.id_files?.length) {
    await db.storage.from("kyc-docs").remove(data.id_files as string[]);
    await db.from("onsite_profiles").update({ id_files: [] }).eq("trainer_id", id);
  }
  await audit(db, admin.id, outcome === "verified" ? "id_verified" : "id_rejected", "user", id, { note: note || undefined });
  notify(outcome === "verified"
    ? { userId: id, kind: "id", title: "ยืนยันตัวตนผ่านแล้ว", body: "ขายแพ็กเทรนที่ยิมได้เลย", link: "/trainer/onsite/sell", key: `onsite-id:${id}:${Date.now()}` }
    : { userId: id, kind: "id", title: "ยืนยันตัวตนยังไม่ผ่าน", body: note, link: "/trainer/onsite/verify", key: `onsite-id:${id}:${Date.now()}` });
  revalidatePath("/admin", "layout");
  done(BACK, outcome === "verified" ? "ยืนยันตัวตนแล้ว ลบรูปบัตรออกจากระบบแล้ว" : "ส่งกลับให้เทรนเนอร์แก้แล้ว");
}

/** a special ที่ยิม price for one trainer (e.g. a new trainer with a strong record); empty = back to the rules */
export async function adminSetOnsitePrice(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "trainer_id");
  if (!UUID.test(id)) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  const rateRaw = str(formData, "rate"), trialRaw = str(formData, "trial");
  const note = str(formData, "note").slice(0, 300) || null;
  let row: { admin_rate: number | null; admin_trial: number | null; admin_note: string | null } = { admin_rate: null, admin_trial: null, admin_note: null };
  if (rateRaw) {
    const rate = Math.round(Number(rateRaw) * 100), trial = Math.round(Number(trialRaw || rateRaw) * 100);
    const { session } = await getPricing();
    if (!Number.isInteger(rate) || rate < 100 || rate > session.rateMax) done(BACK, `ราคาต่อครั้ง ฿1–฿${session.rateMax / 100}`, true);
    if (!Number.isInteger(trial) || trial < 100 || trial > rate) done(BACK, "ราคาทดลอง ฿1 ถึงราคาต่อครั้ง (ไม่มีทดลองฟรี)", true);
    row = { admin_rate: rate, admin_trial: trial, admin_note: note };
  }
  const { error } = await db.from("onsite_profiles").upsert({ trainer_id: id, ...row });
  if (error) done(BACK, error.message, true);
  // back to the rules: the approved per-pack prices go too (README 6.37); a missing table (SQL not run yet) is fine
  if (!row.admin_rate) await db.from("onsite_plan_prices").delete().eq("trainer_id", id).eq("source", "admin");
  await audit(db, admin.id, row.admin_rate ? "onsite_price_set" : "onsite_price_clear", "user", id, row);
  revalidatePath("/admin", "layout");
  done(BACK, row.admin_rate ? "ตั้งราคาพิเศษแล้ว ใช้กับการขายครั้งถัดไป" : "กลับไปใช้ราคาตามกติกาแล้ว");
}

/** refund unused sessions (after refunding in the gateway): the pack shrinks; trainer and gym parts follow */
export async function adminRefundSessions(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const caseId = str(formData, "case_id");
  const BACK = UUID.test(caseId) ? `/admin/cases/${caseId}` : "/admin/onsite";
  const id = str(formData, "pack_id");
  const n = Number(str(formData, "sessions"));
  const note = str(formData, "note").slice(0, 200);
  if (!UUID.test(id) || !Number.isInteger(n) || n < 1) done(BACK, "ใส่จำนวนครั้งที่คืน", true);
  if (!note) done(BACK, "ใส่เหตุผลหรือเลขอ้างอิงการคืนเงิน", true);
  const { data: k } = await db.from("session_packs").select("id, kind, sessions, refunded_sessions, price_satang, venue_fee_satang, travel_fee_satang, status, paid_at").eq("id", id).maybeSingle();
  if (!k || k.status !== "paid") done(BACK, "ไม่พบแพ็ก", true);
  const { count: used } = await db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("pack_id", id).in("status", USES_SESSION);
  const monthly = k.kind === "monthly";
  const unit = monthly ? "เดือน" : "ครั้ง";
  const left = refundableLeft(k, used ?? 0, todayISO());
  if (n > left) done(BACK, monthly ? `คืนได้ไม่เกิน ${left} เดือนที่ยังไม่เริ่ม` : `คืนได้ไม่เกิน ${left} ครั้งที่ยังไม่ได้ใช้หรือนัด`, true);
  // a monthly plan (README 6.34) ends earlier by the months refunded; sessions booked after the new end go first
  let until: string | null = null;
  if (monthly) {
    until = packExpiry(await getPricing(), { kind: "monthly", sessions: k.sessions - k.refunded_sessions - n }, new Date(Date.parse(k.paid_at as string) + 7 * 3600_000).toISOString().slice(0, 10));
    const { count: after } = await db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("pack_id", id).eq("status", "booked").gte("starts_at", new Date(Date.parse(`${until}T00:00:00+07:00`) + 86_400_000).toISOString());
    if (after) done(BACK, `มีนัดหลังวันที่ ${until} อยู่ ${after} นัด ยกเลิกนัดเหล่านั้นก่อนแล้วค่อยคืนเงิน`, true);
  }
  const { data, error } = await db.from("session_packs").update({ refunded_sessions: k.refunded_sessions + n, ...(until ? { expires_on: until } : {}) }).eq("id", id).eq("refunded_sessions", k.refunded_sessions).select("id");
  if (error || !data?.length) done(BACK, "รายการนี้เพิ่งถูกแก้ ลองอีกครั้ง", true);
  // the travel fee of a pack trained outside a gym is refunded with its sessions (the same sum as a client's request)
  const amount = refundAmount({ ...k, travel_fee_satang: k.travel_fee_satang ?? 0 }, n);
  await audit(db, admin.id, "onsite_refund", "payment", id, { sessions: n, amount_satang: amount, note });
  if (UUID.test(caseId)) await db.from("case_notes").insert({ case_id: caseId, author_id: admin.id, kind: "action", body: `บันทึกคืนเงิน ${n} ${unit} (฿${(amount / 100).toLocaleString()}) · ${note}` });
  revalidatePath("/admin", "layout");
  done(BACK, `บันทึกคืน ${n} ${unit} (฿${(amount / 100).toLocaleString()}) แล้ว${until ? ` แพ็กเหมาใช้ได้ถึง ${until}` : ""}`);
}

/** more days to use a pack (e.g. illness with a doctor's note, as the package agreement allows) */
export async function adminExtendPack(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "pack_id");
  const days = Number(str(formData, "days"));
  if (!UUID.test(id) || !Number.isInteger(days) || days < 1 || days > 180) done(BACK, "ขยาย 1–180 วัน", true);
  const { data: k } = await db.from("session_packs").select("expires_on, status").eq("id", id).maybeSingle();
  if (!k || k.status !== "paid" || !k.expires_on) done(BACK, "ไม่พบแพ็ก", true);
  const until = addDays(k.expires_on, days);
  await db.from("session_packs").update({ expires_on: until }).eq("id", id);
  await audit(db, admin.id, "onsite_extend", "payment", id, { from: k.expires_on, until, days });
  revalidatePath("/admin", "layout");
  done(BACK, `ขยายถึง ${until} แล้ว`);
}

/**
 * Decide a disputed absence. keep = the report stands; reverse = the other side was right:
 * "client didn't come" reversed → the session goes back to the pack; "trainer didn't come" reversed → it counts as trained.
 */
export async function adminResolveDispute(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "session_id");
  const outcome = str(formData, "outcome");
  const note = str(formData, "note").slice(0, 500);
  if (!UUID.test(id) || !["keep", "reverse"].includes(outcome) || !note) done(BACK, "เลือกผลและใส่เหตุผล", true);
  const { data: s } = await db.from("onsite_sessions").select("status, disputed_at, resolved_at").eq("id", id).maybeSingle();
  if (!s || !s.disputed_at || s.resolved_at) done(BACK, "รายการนี้ถูกจัดการไปแล้ว", true);
  const status = outcome === "keep" ? s.status : s.status === "no_show_client" ? "canceled" : "done";
  await db.from("onsite_sessions").update({ status, resolved_at: new Date().toISOString(), resolved_by: admin.id, resolution_note: note }).eq("id", id);
  await audit(db, admin.id, "onsite_dispute", "payment", id, { from: s.status, to: status, note });
  const ps = await sessionParties(id);
  if (ps) {
    const body = `${whenText(ps.starts_at)} · ${note}`;
    notify(
      { userId: ps.client_id, kind: "dispute", title: "ผู้ดูแลตัดสินข้อโต้แย้งแล้ว", body, link: "/client/onsite", key: `onsite-resolve:${id}:c` },
      { userId: ps.trainer_id, kind: "dispute", title: "ผู้ดูแลตัดสินข้อโต้แย้งแล้ว", body, link: "/trainer/onsite", key: `onsite-resolve:${id}:t` },
    );
  }
  revalidatePath("/admin", "layout");
  done(BACK, "บันทึกผลแล้ว ทั้งสองฝ่ายเห็นผลในแอป");
}
