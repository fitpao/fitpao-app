"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";

/**
 * สมาชิกเทรนเนอร์ V2, the admin's side (README 6.71): approve the prices and the fee policy (a decision recorded with
 * who and when; nothing sells before it), and set the launch price (ผู้ก่อตั้ง). Every change is audited.
 */
const BACK = "/admin/trainer-v2";
const MISSING = "ยังไม่ได้รันไฟล์ SQL ของสมาชิกเทรนเนอร์ V2 (20261220000000 ถึง 20261222000000)";

export async function adminApproveTrainerV2() {
  const { admin, db } = await requireAdmin();
  const [{ data: plans, error }, { data: pols }] = await Promise.all([
    db.from("trainer_saas_plan_versions").select("id, plan_key, version, status").neq("status", "retired").order("version", { ascending: false }),
    db.from("fee_policy_versions").select("id, version, status").neq("status", "retired").order("version", { ascending: false }),
  ]);
  if (error) done(BACK, MISSING, true);
  const now = new Date().toISOString(), today = now.slice(0, 10);
  const latest = new Map<string, { id: string; status: string }>();
  for (const p of plans ?? []) if (!latest.has(p.plan_key as string)) latest.set(p.plan_key as string, p as { id: string; status: string });
  const drafts = [...latest.values()].filter((p) => p.status === "draft").map((p) => p.id);
  if (drafts.length) await db.from("trainer_saas_plan_versions").update({ status: "approved", approved_by: admin.id, approved_at: now, effective_from: today }).in("id", drafts);
  const pol = (pols ?? [])[0] as { id: string; status: string } | undefined;
  if (pol?.status === "draft") await db.from("fee_policy_versions").update({ status: "approved", approved_by: admin.id, approved_at: now }).eq("id", pol.id);
  await audit(db, admin.id, "trainer_v2_approved", "setting", "trainer_v2", { plans: drafts, policy: pol?.status === "draft" ? pol.id : null });
  revalidatePath(BACK);
  done(BACK, drafts.length || pol?.status === "draft" ? "อนุมัติราคาแพ็กและอัตราค่าคอมแล้ว เปิดสวิตช์ได้เลย" : "อนุมัติไว้แล้ว");
}

const baht = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!s) return null;
  return /^\d+(\.\d{1,2})?$/.test(s) && Number(s) > 0 && Number(s) <= 1_000_000 ? Math.round(Number(s) * 100) : NaN;
};

export async function adminSetLaunch(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = String(formData.get("plan_version_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) done(BACK, "ไม่พบแพ็ก", true);
  const annual = baht(formData.get("launch_annual")), monthly = baht(formData.get("launch_monthly"));
  if (Number.isNaN(annual) || Number.isNaN(monthly)) done(BACK, "ราคาเปิดตัวไม่ถูกต้อง", true);
  const limitRaw = String(formData.get("launch_limit") ?? "").trim();
  const limit = limitRaw ? Number(limitRaw) : null;
  if (limit != null && (!Number.isInteger(limit) || limit < 1 || limit > 100000)) done(BACK, "จำนวนสิทธิ์ 1–100,000", true);
  const ends = String(formData.get("launch_ends_on") ?? "").trim();
  if (ends && !/^\d{4}-\d{2}-\d{2}$/.test(ends)) done(BACK, "วันสิ้นสุดไม่ถูกต้อง", true);
  const { data: v } = await db.from("trainer_saas_plan_versions").select("plan_key, monthly_satang, annual_satang").eq("id", id).maybeSingle();
  if (!v || v.plan_key === "free") done(BACK, "ไม่พบแพ็ก", true);
  if ((annual != null && annual >= Number(v.annual_satang)) || (monthly != null && monthly >= Number(v.monthly_satang))) done(BACK, "ราคาเปิดตัวต้องต่ำกว่าราคาปกติ", true);
  const row = { launch_annual_satang: annual, launch_monthly_satang: monthly, launch_limit: limit, launch_ends_on: ends || null, launch_locked: formData.get("launch_locked") === "on" };
  const { error } = await db.from("trainer_saas_plan_versions").update(row).eq("id", id);
  if (error) done(BACK, MISSING, true);
  await audit(db, admin.id, "trainer_v2_launch_price", "setting", id, { plan: v.plan_key, ...row });
  revalidatePath(BACK);
  done(BACK, `บันทึกราคาเปิดตัว ${String(v.plan_key).toUpperCase()} แล้ว (ใช้กับการซื้อใหม่ตั้งแต่ตอนนี้ ที่ซื้อไปแล้วไม่เปลี่ยน)`);
}
