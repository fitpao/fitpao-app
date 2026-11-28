"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUserId } from "@/lib/auth";
import { firstIssue, programPayloadSchema, setLogSchema, type ProgramPayload } from "@/lib/validators";
import { planDrugMessage, planError, planHasDrug } from "@/lib/supps";
import { athleteEnabled } from "@/lib/switches";
import { canonical, checkExerciseName } from "@/lib/exercises";
import { addToLibrary, exerciseLibrary } from "@/lib/exercises-data";

export type ActionResult = { ok: true } | { ok: false; error: string };

const NOT_PAID = "ลูกค้ายังไม่ได้ซื้อแพ็กเกจ (หรือแพ็กเกจหมดแล้ว) ส่งโปรแกรมได้เมื่อลูกค้าจ่ายแล้ว";

// ---------- Trainer ----------

export async function createProgram(payload: ProgramPayload): Promise<ActionResult> {
  const parsed = programPayloadSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (planHasDrug(parsed.data)) return { ok: false, error: planDrugMessage(await athleteEnabled()) };
  // names use the shared library's spelling ("lat pull-down" → Lat Pulldown); new ones join it after saving
  const lib = await exerciseLibrary();
  for (const day of parsed.data.days)
    for (const e of day.exercises) {
      const bad = checkExerciseName(e.name);
      if (bad) return { ok: false, error: `${e.name}: ${bad}` };
      e.name = canonical(lib, e.name);
    }

  const supabase = await createClient();
  // online coaching starts after the client buys a package (the database refuses the program otherwise)
  const { data: paid } = await supabase.rpc("client_paid", { p_client: parsed.data.client_id });
  if (!paid) return { ok: false, error: NOT_PAID };
  // RPC ทำงานใน transaction เดียว + RLS เช็คว่าเป็นลูกค้าของเทรนเนอร์คนนี้จริง
  const { error } = await supabase.rpc("create_program", { payload: parsed.data });
  if (error) return { ok: false, error: planError(error.message, await athleteEnabled()) };
  // a submitted intake counts as reviewed once the coach plans for it (held-for-clearance intakes stay held)
  await supabase.rpc("approve_intake", { p_client: parsed.data.client_id });
  await addToLibrary(parsed.data.days.flatMap((d) => d.exercises.map((e) => e.name)), lib);

  revalidatePath(`/trainer/clients/${parsed.data.client_id}`);
  redirect(`/trainer/clients/${parsed.data.client_id}?created=program`);
}

export async function deleteProgram(formData: FormData) {
  const programId = String(formData.get("program_id"));
  const clientId = String(formData.get("client_id"));
  const supabase = await createClient();
  await supabase.from("programs").delete().eq("id", programId);
  revalidatePath(`/trainer/clients/${clientId}`);
}

// ---------- Client ----------

export async function saveSetLog(input: {
  workout_exercise_id: string;
  set_number: number;
  reps: number | null;
  weight_kg: number | null;
  rpe: number | null;
}): Promise<ActionResult> {
  const parsed = setLogSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };

  const supabase = await createClient();
  const { error } = await supabase.from("set_logs").upsert(
    {
      ...parsed.data,
      client_id: userId,
      logged_at: new Date().toISOString(),
    },
    { onConflict: "workout_exercise_id,set_number" },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function deleteSetLog(workoutExerciseId: string, setNumber: number): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("set_logs")
    .delete()
    .eq("workout_exercise_id", workoutExerciseId)
    .eq("set_number", setNumber);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function checkInWorkout(workoutId: string, rating: number | null, note: string): Promise<ActionResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  if (rating != null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) return { ok: false, error: "ให้คะแนน 1–5" };
  if (note.length > 1000) return { ok: false, error: "บันทึกยาวเกิน 1,000 ตัวอักษร" };
  const supabase = await createClient();
  const { error } = await supabase.from("workout_checkins").upsert({
    workout_id: workoutId,
    client_id: userId,
    rating,
    client_note: note.trim() || null,
    completed_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client", "layout");
  return { ok: true };
}

export async function undoCheckIn(workoutId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("workout_checkins").delete().eq("workout_id", workoutId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client", "layout");
  return { ok: true };
}
