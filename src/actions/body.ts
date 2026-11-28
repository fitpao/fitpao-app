"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserId } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { bodyLogSchema, firstIssue, type BodyLogInput } from "@/lib/validators";
import type { ActionResult } from "./workouts";

export async function saveBodyLog(input: BodyLogInput): Promise<ActionResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  const parsed = bodyLogSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;
  if (d.log_date > todayISO()) return { ok: false, error: "วันที่วัดต้องไม่เกินวันนี้" };
  // the photo must sit in the client's own folder (the storage policy enforces it again)
  if (d.photo_path && !d.photo_path.startsWith(`${userId}/`)) return { ok: false, error: "ไฟล์ไม่ถูกต้อง" };

  const supabase = await createClient();
  const { error } = await supabase.from("body_logs").insert({ ...d, note: d.note || null, client_id: userId });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client/body");
  return { ok: true };
}

export async function deleteBodyLog(formData: FormData) {
  const supabase = await createClient();
  const { data } = await supabase.from("body_logs").delete().eq("id", String(formData.get("log_id"))).select("photo_path").maybeSingle();
  if (data?.photo_path) await supabase.storage.from("body-photos").remove([data.photo_path]);
  revalidatePath("/client/body");
}
