"use server";

import { createClient as createSupabase } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, requireAdmin } from "@/lib/admin";
import { parsePatch, reasonIssue, tableOf } from "@/lib/admin-data";
import { loadRow } from "@/lib/admin-data-data";
import { overLimit } from "@/lib/rate-limit-db";
import { supabaseUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/**
 * แก้ข้อมูล (README 6.43). The changes go through the database functions as the signed-in admin (their own session,
 * not the secret key), so the rules live in one place: the password typed again in the last 10 minutes, listed
 * columns only, a reason, before/after kept, and a second admin for money, a role and the login e-mail (only once
 * there are two admins: with one, those apply at once too — admin_two_needed in the SQL).
 */
const BACK = "/admin/data";
/** redirect back to the same place on the page (tab, table, record) with a one-line result */
const reply = (formData: FormData, message: string, isError = false): never => {
  const t = String(formData.get("t") ?? "");
  const id = String(formData.get("id") ?? "");
  const tab = String(formData.get("tab") ?? "");
  const q = new URLSearchParams();
  if (["edit", "pending", "history", "self"].includes(tab)) q.set("tab", tab);
  if (tableOf(t)) q.set("t", t);
  if (/^[0-9a-f-]{36}$/i.test(id)) q.set("id", id);
  q.set(isError ? "error" : "ok", message);
  redirect(`${BACK}?${q}`);
};
const dbMessage = (e: { message?: string } | null) => (e?.message ?? "บันทึกไม่สำเร็จ").replace(/^.*?: /, "").slice(0, 200);

type EditResult = { id?: string; status: string; email?: string | null; row_id?: string };
/**
 * The login e-mail is Auth's: once the change applies (one admin, or approved by a second), the server changes it,
 * confirmed (the team checked it is the person's). If Auth refuses, the change is marked not used.
 */
async function applyEmail(db: Awaited<ReturnType<typeof requireAdmin>>["db"], adminId: string, editId: string, r: EditResult): Promise<string | null> {
  if (r.status !== "applied" || !r.email || !r.row_id) return null;
  const { error } = await db.auth.admin.updateUserById(r.row_id, { email: r.email, email_confirm: true });
  if (error) {
    await db.from("admin_data_edits").update({ status: "stale" }).eq("id", editId);
    return `เปลี่ยนอีเมลไม่สำเร็จ: ${error.message.slice(0, 120)}`;
  }
  await audit(db, adminId, "data_email", "user", r.row_id, { edit: editId });
  return null;
}

/** the admin types their password again: editing is open for 10 minutes */
export async function adminStepUp(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const password = String(formData.get("password") ?? "");
  if (!password) reply(formData, "ใส่รหัสผ่าน", true);
  if (await overLimit([["stepup_user", admin.id]])) reply(formData, "ใส่รหัสผ่านผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่", true);
  const { data: u } = await db.auth.admin.getUserById(admin.id);
  const email = u?.user?.email;
  if (!email) reply(formData, "ไม่พบอีเมลของบัญชีนี้", true);
  // a client of its own, no cookies: checks the password without touching the admin's session
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const checker = createSupabase(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await checker.auth.signInWithPassword({ email: email!, password });
  if (error || data.user?.id !== admin.id) {
    await audit(db, admin.id, "data_stepup_failed", "data", null);
    reply(formData, "รหัสผ่านไม่ถูกต้อง", true);
  }
  // the extra session made by the check is closed at once
  if (data.session) await db.auth.admin.signOut(data.session.access_token, "local").catch(() => undefined);
  const until = new Date(Date.now() + 10 * 60_000).toISOString();
  const { error: e2 } = await db.from("admin_stepups").upsert({ admin_id: admin.id, until });
  if (e2) reply(formData, "เปิดการแก้ไม่สำเร็จ (รัน SQL 20261208020000_admin_data.sql แล้วหรือยัง)", true);
  await audit(db, admin.id, "data_stepup", "data", null);
  reply(formData, "ยืนยันแล้ว แก้ข้อมูลได้ 10 นาที");
}

/** close editing now (leaving the desk) */
export async function adminLockNow(formData: FormData) {
  const { admin, db } = await requireAdmin();
  await db.from("admin_stepups").delete().eq("admin_id", admin.id);
  reply(formData, "ล็อกการแก้ข้อมูลแล้ว");
}

/** save one record: the changed fields only; each part applies now or waits for a second admin */
export async function adminSaveEdit(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const t = tableOf(String(formData.get("t") ?? ""));
  const id = String(formData.get("id") ?? "");
  if (!t) reply(formData, "เลือกประเภทข้อมูล", true);
  const reason = String(formData.get("reason") ?? "").trim();
  const issue = reasonIssue(reason);
  if (issue) reply(formData, issue, true);
  const found = await loadRow(db, t!, id);
  if (!found) reply(formData, "ไม่พบรายการนี้", true);
  const { patches, error } = parsePatch(t!, (k) => (formData.has(k) ? String(formData.get(k)) : null), found!.row);
  if (error) reply(formData, error, true);
  const parts = Object.entries(patches);
  if (!parts.length) reply(formData, "ยังไม่ได้แก้อะไร", true);
  const supabase = await createClient();
  const results: string[] = [];
  for (const [table, patch] of parts) {
    const { data, error: e } = await supabase.rpc("admin_edit", { p_table: table, p_id: id, p_patch: patch, p_reason: reason, p_title: `${t!.label}: ${found!.title}` });
    if (e) reply(formData, `${results.length ? `${results.join(" · ")} · ` : ""}${dbMessage(e)}`, true);
    const r = data as EditResult;
    const emailError = await applyEmail(db, admin.id, r.id ?? "", r);
    if (emailError) reply(formData, `${results.length ? `${results.join(" · ")} · ` : ""}${emailError}`, true);
    results.push(r.status === "pending" ? (table === "auth_email" ? "อีเมลรอแอดมินคนที่สองอนุมัติ" : "รอแอดมินคนที่สองอนุมัติ") : "บันทึกแล้ว");
  }
  revalidatePath(BACK);
  reply(formData, [...new Set(results)].join(" · "));
}

/** a second admin approves or turns down a held change (never the one who asked) */
export async function adminDecideEdit(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const editId = String(formData.get("edit") ?? "");
  const approve = formData.get("approve") === "1";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_decide_edit", { p_edit: editId, p_approve: approve });
  if (error) reply(formData, dbMessage(error), true);
  const r = data as EditResult;
  const emailError = await applyEmail(db, admin.id, editId, r);
  if (emailError) reply(formData, emailError, true);
  revalidatePath(BACK);
  reply(formData, r.status === "applied" ? "อนุมัติแล้ว มีผลทันที" : r.status === "stale" ? "ข้อมูลเปลี่ยนไปก่อนอนุมัติ ไม่ได้ใช้ ให้ขอแก้ใหม่" : "ไม่อนุมัติแล้ว", r.status === "stale");
}

export async function adminWithdrawEdit(formData: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_withdraw_edit", { p_edit: String(formData.get("edit") ?? "") });
  if (error || !data) reply(formData, error ? dbMessage(error) : "ถอนได้เฉพาะคำขอของคุณที่ยังรออยู่", true);
  revalidatePath(BACK);
  reply(formData, "ถอนคำขอแล้ว");
}

/** put an applied change back (a new change by the same rules: a held one waits for a second admin again) */
export async function adminRevertEdit(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const reason = String(formData.get("reason") ?? "").trim();
  const issue = reasonIssue(reason);
  if (issue) reply(formData, issue, true);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_revert_edit", { p_edit: String(formData.get("edit") ?? ""), p_reason: reason });
  if (error) reply(formData, dbMessage(error), true);
  const r = data as EditResult;
  const emailError = await applyEmail(db, admin.id, r.id ?? "", r);
  if (emailError) reply(formData, emailError, true);
  revalidatePath(BACK);
  reply(formData, r.status === "pending" ? "ขอย้อนแล้ว รอแอดมินคนที่สองอนุมัติ" : "ย้อนค่าเดิมแล้ว");
}

/** put back something a trainer or gym changed themselves */
export async function adminRevertSelfEdit(formData: FormData) {
  await requireAdmin();
  const reason = String(formData.get("reason") ?? "").trim();
  const issue = reasonIssue(reason);
  if (issue) reply(formData, issue, true);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revert_self_edit", { p_id: String(formData.get("self") ?? ""), p_reason: reason });
  if (error) reply(formData, dbMessage(error), true);
  revalidatePath(BACK);
  reply(formData, "ย้อนค่าเดิมแล้ว");
}
