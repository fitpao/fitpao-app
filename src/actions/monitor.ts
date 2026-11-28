"use server";

import { canonical, checkExerciseName } from "@/lib/exercises";
import { addToLibrary, exerciseLibrary } from "@/lib/exercises-data";
import { revalidatePath } from "next/cache";
import { AVATAR_PATH } from "@/lib/avatar";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, requireMyClient } from "@/lib/auth";
import { addDays, formatThaiDate, todayISO } from "@/lib/dates";
import { PROGRESSION, SNOOZE_DAYS } from "@/lib/monitor";
import { copyWeekSchema, firstIssue, profileSchema, workoutDaySchema, type CopyWeekInput, type WorkoutDayInput } from "@/lib/validators";
import { planDrugMessage, planError, planHasDrug } from "@/lib/supps";
import { athleteEnabled } from "@/lib/switches";
import type { ActionResult } from "./workouts";

/** The coach handled a to-do: hide it for a few days (the app never offers this for safety items) */
export async function snoozeFlag(formData: FormData) {
  const clientId = String(formData.get("client_id"));
  const kind = String(formData.get("kind"));
  const { trainer } = await requireMyClient(clientId);
  if (!/^[a-z0-9-]{1,60}$/.test(kind)) return;
  const supabase = await createClient();
  await supabase.from("flag_snoozes").upsert({ trainer_id: trainer.id, client_id: clientId, kind, until: addDays(todayISO(), SNOOZE_DAYS - 1) });
  revalidatePath("/trainer", "layout");
}

export async function unsnoozeFlag(formData: FormData) {
  const clientId = String(formData.get("client_id"));
  const { trainer } = await requireMyClient(clientId);
  const supabase = await createClient();
  await supabase.from("flag_snoozes").delete().eq("trainer_id", trainer.id).eq("client_id", clientId).eq("kind", String(formData.get("kind")));
  revalidatePath("/trainer", "layout");
}

/** Copy one week to a later week with a progression (done in one database transaction) */
export async function copyWeek(input: CopyWeekInput): Promise<ActionResult> {
  const parsed = copyWeekSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const c = parsed.data;
  if (planHasDrug({ title: c.title, notes: c.notes })) return { ok: false, error: planDrugMessage(await athleteEnabled()) };
  const { trainer, relationship } = await requireMyClient(c.client_id);
  const supabase = await createClient();
  const { error } = await supabase.rpc("copy_week", {
    p_client: c.client_id, p_from: c.from, p_to: c.to, p_progression: c.progression, p_title: c.title, p_notes: c.notes,
  });
  if (error) return { ok: false, error: planError(error.message, await athleteEnabled()) };
  if (c.notify)
    await supabase.from("messages").insert({
      relationship_id: relationship.id, sender_id: trainer.id,
      body: `โปรแกรมสัปดาห์ ${formatThaiDate(c.to)} – ${formatThaiDate(addDays(c.to, 6))} พร้อมแล้วครับ (${PROGRESSION[c.progression].label})${c.notes ? `\n${c.notes}` : ""}`,
    });
  revalidatePath(`/trainer/clients/${c.client_id}`, "layout");
  revalidatePath("/trainer");
  return { ok: true };
}

/** Edit one planned day before the client logs it */
export async function updateWorkoutDay(input: WorkoutDayInput): Promise<ActionResult> {
  const parsed = workoutDaySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;
  if (planHasDrug({ days: [{ title: d.title, notes: d.notes, exercises: d.is_rest_day ? [] : d.exercises }] })) return { ok: false, error: planDrugMessage(await athleteEnabled()) };
  const { trainer, relationship } = await requireMyClient(d.client_id);
  // names use the shared library's spelling; new ones join it after saving
  const lib = await exerciseLibrary();
  for (const e of d.is_rest_day ? [] : d.exercises) {
    const bad = checkExerciseName(e.name);
    if (bad) return { ok: false, error: `${e.name}: ${bad}` };
    e.name = canonical(lib, e.name);
  }
  const supabase = await createClient();
  const { data: w } = await supabase.from("workouts").select("scheduled_date, client_id").eq("id", d.workout_id).maybeSingle();
  if (!w || w.client_id !== d.client_id) return { ok: false, error: "ไม่พบวันฝึกนี้" };
  const { error } = await supabase.rpc("update_workout_day", {
    payload: { workout_id: d.workout_id, title: d.is_rest_day ? d.title || "Rest day" : d.title, notes: d.notes, is_rest_day: d.is_rest_day, exercises: d.is_rest_day ? [] : d.exercises },
  });
  if (error) return { ok: false, error: planError(error.message, await athleteEnabled()) };
  if (!d.is_rest_day) await addToLibrary(d.exercises.map((e) => e.name), lib);
  if (d.notify)
    await supabase.from("messages").insert({
      relationship_id: relationship.id, sender_id: trainer.id,
      body: `โค้ชปรับโปรแกรม${formatThaiDate(w.scheduled_date, "weekday")}ที่ ${formatThaiDate(w.scheduled_date)} แล้วครับ${d.is_rest_day ? " (เปลี่ยนเป็นวันพัก)" : ` · ${d.title || "Workout"} ${d.exercises.length} ท่า`}`,
    });
  revalidatePath(`/trainer/clients/${d.client_id}`, "layout");
  revalidatePath("/trainer");
  return { ok: true };
}

/** Name and phone on the account page (role and invite code are not editable) */
export async function updateProfile(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const me = await getCurrentProfile();
  if (!me) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  const parsed = profileSchema.safeParse({ full_name: formData.get("full_name"), phone: formData.get("phone") ?? "" });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  // an approved trainer's name is on their coach page: it changes through โปรไฟล์ของฉัน with the admin's OK
  if (me.role === "trainer" && me.approved_at && parsed.data.full_name !== me.full_name) return { ok: false, error: "เปลี่ยนชื่อได้ที่หน้าโปรไฟล์ของฉัน (รอแอดมินอนุมัติ)" };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ full_name: parsed.data.full_name, phone: parsed.data.phone || null }).eq("id", me.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * The account's profile picture (README 6.54): the browser uploads it to avatars/{my id}/…, then this saves the path
 * (or clears it) and removes the old file. Only a file in my own folder is accepted.
 */
export async function setAvatar(formData: FormData): Promise<ActionResult> {
  const me = await getCurrentProfile();
  if (!me) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  const path = String(formData.get("path") ?? "");
  if (path && (!AVATAR_PATH.test(path) || !path.startsWith(`${me.id}/`))) return { ok: false, error: "รูปไม่ถูกต้อง ลองเลือกใหม่" };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ avatar_url: path || null }).eq("id", me.id);
  if (error) return { ok: false, error: "บันทึกรูปไม่สำเร็จ ลองใหม่อีกครั้ง" };
  // the old picture goes (mine only)
  if (me.avatar_url && me.avatar_url !== path && me.avatar_url.startsWith(`${me.id}/`)) await supabase.storage.from("avatars").remove([me.avatar_url]);
  revalidatePath("/", "layout");
  return { ok: true };
}
