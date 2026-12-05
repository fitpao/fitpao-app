"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import type { Term } from "@/lib/trainer-v2";

/**
 * Buying or renewing a trainer plan (README 6.68, 6.71). Only while the switch trainer_v2 is on AND the plan version is
 * approved: a draft price is never sold. create_saas_order picks the price (the launch price for ผู้ก่อตั้ง on a first
 * purchase while places last, else the list price) under a lock. Manual renewal: each period is its own invoice, paid
 * by transfer (the admin approves the slip; activate_saas_invoice turns it on). Plan changes mid-term are refused.
 */
function back(msg: string, err = true): never {
  redirect(`/trainer/membership?${err ? "error" : "ok"}=${encodeURIComponent(msg)}`);
}

export async function startPlanPurchase(formData: FormData) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).trainer_v2) redirect("/trainer");
  const key = String(formData.get("plan") ?? "");
  const term: Term = formData.get("term") === "year" ? "year" : "month";
  if (key !== "coach" && key !== "pro") back("เลือกแพ็ก COACH หรือ PRO");
  // the price (list, launch for ผู้ก่อตั้ง, or a locked one) and the order are decided in the database under a lock
  const { data, error } = await createAdminClient().rpc("create_saas_order", { p_trainer: me.id, p_plan_key: key, p_term: term });
  if (error) {
    const m = error.message;
    back(/plan_not_approved/.test(m) ? "แพ็กนี้ยังไม่เปิดขาย" : /change_mid_term/.test(m) ? "เปลี่ยนแพ็กหรือรอบบิลกลางรอบยังไม่เปิด ต่ออายุแพ็กเดิมได้ หรือรอหมดรอบแล้วเลือกใหม่" : /does not exist|schema cache/.test(m) ? "ยังไม่ได้รันไฟล์ SQL 20261222000000" : "เริ่มการซื้อไม่สำเร็จ ลองอีกครั้ง");
  }
  const inv = (Array.isArray(data) ? data[0] : data) as { id: string } | null;
  if (!inv) back("เริ่มการซื้อไม่สำเร็จ ลองอีกครั้ง");
  revalidatePath("/trainer/membership");
  redirect(`/pay/transfer/${inv.id}`);
}

/** cancel at the end of the paid period (nothing is cut mid-term; no automatic charge exists to stop) */
export async function cancelAtPeriodEnd(formData: FormData) {
  const me = await requireRole("trainer");
  const on = formData.get("on") === "1";
  await createAdminClient().from("trainer_saas_subscriptions").update({ cancel_at_period_end: on }).eq("trainer_id", me.id).eq("status", "active");
  revalidatePath("/trainer/membership");
  back(on ? "จะไม่ต่ออายุ ใช้ได้ถึงวันหมดรอบนี้" : "ยกเลิกการไม่ต่ออายุแล้ว", false);
}
