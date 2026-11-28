"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserId } from "@/lib/auth";
import type { ActionResult } from "./workouts";

export async function createFormCheck(input: {
  exercise_name: string;
  video_path: string;
  note: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  if (!input.exercise_name.trim()) return { ok: false, error: "ระบุชื่อท่า" };
  if (input.exercise_name.trim().length > 120 || input.note.length > 1000) return { ok: false, error: "ข้อความยาวเกินไป" };
  if (!input.video_path.startsWith(`${userId}/`)) return { ok: false, error: "ไฟล์ไม่ถูกต้อง" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("form_checks")
    .insert({
      client_id: userId,
      exercise_name: input.exercise_name.trim(),
      video_path: input.video_path,
      client_note: input.note.trim() || null,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client/form-check");
  // TODO: แจ้งเตือนเทรนเนอร์ (LINE Notify/Messaging API, email, push) ด้วย Database Webhook หรือ Edge Function
  return { ok: true, id: data.id };
}

export async function addFormComment(formCheckId: string, body: string, videoTime: number | null): Promise<ActionResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  if (!body.trim()) return { ok: false, error: "พิมพ์คอมเมนต์ก่อน" };
  if (body.length > 2000) return { ok: false, error: "คอมเมนต์ยาวเกิน 2,000 ตัวอักษร" };
  if (videoTime != null && (!Number.isFinite(videoTime) || videoTime < 0 || videoTime > 36_000)) return { ok: false, error: "เวลาในคลิปไม่ถูกต้อง" };
  const supabase = await createClient();
  const { error } = await supabase.from("form_check_comments").insert({
    form_check_id: formCheckId,
    author_id: userId,
    body: body.trim(),
    video_time_seconds: videoTime != null ? Math.round(videoTime * 100) / 100 : null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/client/form-check/${formCheckId}`);
  revalidatePath(`/trainer/form-checks/${formCheckId}`);
  return { ok: true };
}

export async function submitReview(formCheckId: string, score: number, summary: string): Promise<ActionResult> {
  if (!Number.isInteger(score) || score < 1 || score > 10) return { ok: false, error: "ให้คะแนน 1–10" };
  if (summary.length > 2000) return { ok: false, error: "สรุปยาวเกิน 2,000 ตัวอักษร" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("form_checks")
    .update({ status: "reviewed", score, summary: summary.trim() || null, reviewed_at: new Date().toISOString() })
    .eq("id", formCheckId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "ไม่มีสิทธิ์ตรวจคลิปนี้" };
  revalidatePath("/trainer", "layout");
  revalidatePath(`/client/form-check/${formCheckId}`);
  return { ok: true };
}

export async function deleteFormCheck(formCheckId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("form_checks")
    .delete()
    .eq("id", formCheckId)
    .eq("status", "pending")
    .select("video_path")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (data?.video_path) await supabase.storage.from("form-videos").remove([data.video_path]);
  revalidatePath("/client/form-check");
  return { ok: true };
}
