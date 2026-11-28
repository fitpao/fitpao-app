"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { checkCase, checkNote, NOTE_KIND, OUTCOME, outcomeSuspends, type CaseOutcome, type NoteKind } from "@/lib/cases";
import { notify, whenText } from "@/lib/notify-onsite";
import { addCaseNote } from "@/lib/case-data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function adminOpenCase(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const trainerId = str(formData, "trainer_id");
  const category = str(formData, "category");
  const summary = str(formData, "summary");
  const back = `/admin/users/${trainerId}`;
  if (!UUID.test(trainerId)) done("/admin/cases", "ไม่พบเทรนเนอร์", true);
  const bad = checkCase({ category, summary });
  if (bad) done(back, bad, true);
  const { data: t } = await db.from("profiles").select("role").eq("id", trainerId).maybeSingle();
  if (t?.role !== "trainer") done(back, "เปิดแฟ้มได้เฉพาะเทรนเนอร์", true);
  const { data, error } = await db.from("trainer_cases").insert({ trainer_id: trainerId, category, summary, opened_by: admin.id }).select("id").single();
  if (error) done(back, "เปิดแฟ้มไม่สำเร็จ", true);
  await audit(db, admin.id, "case_open", "user", trainerId, { case: data.id, category });
  revalidatePath("/admin", "layout");
  done(`/admin/cases/${data.id}`, "เปิดแฟ้มคดีแล้ว");
}

export async function adminCaseNote(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const caseId = str(formData, "case_id");
  const kind = str(formData, "kind");
  const body = str(formData, "body");
  const back = `/admin/cases/${caseId}`;
  if (!UUID.test(caseId)) done("/admin/cases", "ไม่พบแฟ้ม", true);
  const bad = checkNote({ kind, body });
  if (bad) done(back, bad, true);
  const { data: c } = await db.from("trainer_cases").select("status, trainer_id").eq("id", caseId).maybeSingle();
  if (!c) done("/admin/cases", "ไม่พบแฟ้ม", true);
  if (c.status === "closed") done(back, "แฟ้มนี้ปิดแล้ว เปิดแฟ้มใหม่ถ้ามีเรื่องเพิ่ม", true);
  await addCaseNote(db, caseId, admin.id, kind as NoteKind, body);
  await audit(db, admin.id, "case_note", "user", c.trainer_id as string, { case: caseId, kind: NOTE_KIND[kind as NoteKind] });
  revalidatePath(back);
  done(back, "บันทึกแล้ว");
}

/** close with an outcome that matches the account (suspend or lift the suspension on the user page first) */
export async function adminCloseCase(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const caseId = str(formData, "case_id");
  const outcome = str(formData, "outcome") as CaseOutcome;
  const note = str(formData, "note");
  const back = `/admin/cases/${caseId}`;
  if (!UUID.test(caseId)) done("/admin/cases", "ไม่พบแฟ้ม", true);
  if (!(outcome in OUTCOME)) done(back, "เลือกผลการพิจารณา", true);
  if (note.length < 2) done(back, "สรุปเหตุผลของการตัดสิน (บันทึกไว้ในแฟ้ม)", true);
  const { data: c } = await db.from("trainer_cases").select("status, trainer_id, trainer:profiles!trainer_cases_trainer_id_fkey(suspended_at)").eq("id", caseId).maybeSingle();
  if (!c || c.status !== "open") done(back, "แฟ้มนี้ปิดแล้ว", true);
  const suspended = !!(Array.isArray(c.trainer) ? c.trainer[0] : c.trainer as { suspended_at: string | null } | null)?.suspended_at;
  if (outcomeSuspends(outcome) && !suspended) done(back, "บัญชียังไม่ถูกระงับ ระงับที่หน้าผู้ใช้ก่อน แล้วค่อยปิดแฟ้ม", true);
  if (!outcomeSuspends(outcome) && suspended) done(back, "บัญชียังถูกระงับอยู่ ยกเลิกการระงับก่อน หรือเลือกผลว่าระงับ", true);
  await addCaseNote(db, caseId, admin.id, "action", `ปิดแฟ้ม: ${OUTCOME[outcome]} · ${note}`);
  const { error } = await db.from("trainer_cases").update({ status: "closed", outcome, closed_at: new Date().toISOString(), closed_by: admin.id }).eq("id", caseId).eq("status", "open");
  if (error) done(back, "ปิดแฟ้มไม่สำเร็จ", true);
  await audit(db, admin.id, "case_close", "user", c.trainer_id as string, { case: caseId, outcome });
  revalidatePath("/admin", "layout");
  done(back, `ปิดแฟ้มแล้ว: ${OUTCOME[outcome]}`);
}

/**
 * Move a trainer's online clients to another trainer: their history, programs and plans become visible to the new
 * trainer (access follows the active relationship); the old trainer loses access at once. Both sides are told.
 */
export async function adminMoveClients(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const from = str(formData, "from_id");
  const to = str(formData, "to_id");
  const caseId = str(formData, "case_id");
  const clients = formData.getAll("client_id").map(String).filter((x) => UUID.test(x));
  const back = UUID.test(caseId) ? `/admin/cases/${caseId}` : `/admin/users/${from}`;
  if (!UUID.test(from) || !UUID.test(to)) done(back, "เลือกเทรนเนอร์คนใหม่", true);
  if (!clients.length) done(back, "เลือกลูกค้าที่จะย้ายอย่างน้อย 1 คน", true);
  const { data: n, error } = await db.rpc("admin_move_clients", { p_from: from, p_to: to, p_clients: clients });
  if (error) done(back, /approved|suspended/.test(error.message) ? "เทรนเนอร์คนใหม่ต้องอนุมัติแล้วและไม่ถูกระงับ" : "ย้ายไม่สำเร็จ", true);
  const [{ data: newT }, { data: oldT }] = await Promise.all([db.from("profiles").select("full_name").eq("id", to).maybeSingle(), db.from("profiles").select("full_name").eq("id", from).maybeSingle()]);
  const newName = newT?.full_name || "เทรนเนอร์คนใหม่";
  notify(
    ...clients.map((c) => ({ userId: c, kind: "coach", title: `โค้ชของคุณเปลี่ยนเป็น ${newName}`, body: "ฟิตเป้าย้ายคุณไปยังโค้ชคนใหม่ แพ็กเกจและประวัติของคุณยังอยู่ครบ โค้ชคนใหม่จะทักมาในแชท", link: "/client", key: `move:${c}:${to}:${Date.now()}` })),
    { userId: to, kind: "coach", title: `ได้รับลูกค้าใหม่ ${n ?? clients.length} คน`, body: `ย้ายมาจาก ${oldT?.full_name ?? "โค้ชคนเดิม"} โดยทีมงานฟิตเป้า ดูประวัติและโปรแกรมเดิมของลูกค้าได้เลย`, link: "/trainer/clients", key: `move-in:${to}:${Date.now()}` },
  );
  if (UUID.test(caseId)) await addCaseNote(db, caseId, admin.id, "action", `ย้ายลูกค้าออนไลน์ ${n ?? 0} คนไปที่ ${newName}`);
  await audit(db, admin.id, "move_clients", "user", from, { to, count: n, case: UUID.test(caseId) ? caseId : undefined });
  revalidatePath("/admin", "layout");
  done(back, `ย้ายลูกค้า ${n ?? 0} คนไปที่ ${newName} แล้ว และแจ้งทั้งสองฝ่าย`);
}

/** cancel the trainer's coming sessions at the gym (they don't use up the client's pack) and tell the clients */
export async function adminCancelTrainerSessions(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const trainerId = str(formData, "trainer_id");
  const caseId = str(formData, "case_id");
  const back = UUID.test(caseId) ? `/admin/cases/${caseId}` : `/admin/users/${trainerId}`;
  if (!UUID.test(trainerId)) done(back, "ไม่พบเทรนเนอร์", true);
  const { data: rows } = await db.from("onsite_sessions").update({ status: "canceled", resolution_note: "ทีมงานยกเลิก: เทรนเนอร์ไม่สามารถให้บริการได้ ไม่หักครั้งจากแพ็ก", resolved_at: new Date().toISOString() })
    .eq("trainer_id", trainerId).eq("status", "booked").gt("starts_at", new Date().toISOString()).select("id, client_id, starts_at");
  const list = rows ?? [];
  if (list.length) notify(...list.map((s) => ({ userId: s.client_id as string, kind: "onsite", title: "นัดเทรนถูกยกเลิกโดยทีมงาน", body: `นัด ${whenText(s.starts_at as string)} ไม่หักครั้งจากแพ็ก ทีมงานจะติดต่อเรื่องครั้งที่เหลือ (คืนเงินหรือเทรนกับคนใหม่)`, link: "/client/onsite", key: `cancel-admin:${s.id}` })));
  if (UUID.test(caseId)) await addCaseNote(db, caseId, admin.id, "action", `ยกเลิกนัดที่ยิมที่จะถึง ${list.length} นัด และแจ้งลูกค้า`);
  await audit(db, admin.id, "cancel_sessions", "user", trainerId, { count: list.length, case: UUID.test(caseId) ? caseId : undefined });
  revalidatePath("/admin", "layout");
  done(back, list.length ? `ยกเลิก ${list.length} นัดแล้ว แจ้งลูกค้าแล้ว` : "ไม่มีนัดที่จะถึง");
}
