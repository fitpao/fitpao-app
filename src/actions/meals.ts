"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUserId } from "@/lib/auth";
import { isISODate } from "@/lib/dates";
import { firstIssue, mealPlanPayloadSchema, type MealPlanPayload } from "@/lib/validators";
import { planDrugMessage, planError, planHasDrug } from "@/lib/supps";
import { athleteEnabled } from "@/lib/switches";
import type { ActionResult } from "./workouts";

// ---------- Trainer ----------

/** onsite: a trainer at the gym planning for a client with a paid pack and no online package running (can_plan_meals) */
export async function createMealPlan(payload: MealPlanPayload, onsite = false): Promise<ActionResult> {
  const parsed = mealPlanPayloadSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (planHasDrug(parsed.data)) return { ok: false, error: planDrugMessage(await athleteEnabled()) };
  const supabase = await createClient();
  if (!onsite) {
    // the online coach plans meals once the client has bought a package (can_plan_meals checks the same)
    const { data: paid } = await supabase.rpc("client_paid", { p_client: parsed.data.client_id });
    if (!paid) return { ok: false, error: "ลูกค้ายังไม่ได้ซื้อแพ็กเกจ (หรือแพ็กเกจหมดแล้ว) ส่งแผนอาหารได้เมื่อลูกค้าจ่ายแล้ว" };
  }
  const { error } = await supabase.rpc("create_meal_plan", { payload: parsed.data });
  if (error) return { ok: false, error: /row-level security/i.test(error.message) ? "คุณไม่ได้เป็นผู้วางแผนอาหารของลูกค้ารายนี้ (ลูกค้าเลือกได้ว่าให้ใครวาง ถ้าลูกค้าส่งคำขอมา กดรับในหน้าลูกค้า)" : planError(error.message, await athleteEnabled()) };
  await supabase.rpc("approve_intake", { p_client: parsed.data.client_id }); // held-for-clearance intakes stay held
  const back = onsite ? `/trainer/onsite/clients/${parsed.data.client_id}` : `/trainer/clients/${parsed.data.client_id}`;
  revalidatePath(back);
  revalidatePath("/client", "layout");
  redirect(`${back}?${onsite ? "ok=" + encodeURIComponent("ส่งแผนอาหารให้ลูกค้าแล้ว") : "created=meal-plan"}`);
}

export async function deleteMealPlan(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("meal_plans").delete().eq("id", String(formData.get("meal_plan_id")));
  revalidatePath(`/trainer/clients/${formData.get("client_id")}`);
}

export async function giveMealFeedback(formData: FormData) {
  const feedback = String(formData.get("feedback") ?? "").trim().slice(0, 2000);
  if (!feedback) return;
  const supabase = await createClient();
  await supabase
    .from("meal_logs")
    .update({ trainer_feedback: feedback, feedback_at: new Date().toISOString() })
    .eq("id", String(formData.get("log_id")));
  revalidatePath(`/trainer/clients/${formData.get("client_id")}`);
  revalidatePath(`/trainer/onsite/clients/${formData.get("client_id")}`);
}

// ---------- Client ----------

export async function createMealLog(input: {
  meal_id: string | null;
  log_date: string;
  photo_path: string;
  note: string;
}): Promise<ActionResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  if (!isISODate(input.log_date)) return { ok: false, error: "วันที่ไม่ถูกต้อง" };
  // path ต้องอยู่ในโฟลเดอร์ของตัวเอง (storage policy บังคับซ้ำอีกชั้น)
  if (!input.photo_path.startsWith(`${userId}/`)) return { ok: false, error: "ไฟล์ไม่ถูกต้อง" };
  if (input.note.length > 1000) return { ok: false, error: "บันทึกยาวเกิน 1,000 ตัวอักษร" };

  const supabase = await createClient();
  const { error } = await supabase.from("meal_logs").insert({
    client_id: userId,
    meal_id: input.meal_id,
    log_date: input.log_date,
    photo_path: input.photo_path,
    client_note: input.note.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client/meals");
  return { ok: true };
}

export async function deleteMealLog(logId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data } = await supabase.from("meal_logs").delete().eq("id", logId).select("photo_path").maybeSingle();
  if (data?.photo_path) await supabase.storage.from("meal-photos").remove([data.photo_path]);
  revalidatePath("/client/meals");
  return { ok: true };
}
