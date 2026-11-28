"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyCoach, requireMyClient, requireRole } from "@/lib/auth";
import { firstIssue, intakeGoalsSchema, intakeHealthSchema, type IntakeGoalsInput, type IntakeHealthInput } from "@/lib/validators";
import type { ActionResult } from "./workouts";
import { intakeConsents, LEGAL } from "@/lib/legal";
import { userAgent } from "@/lib/request";
import { createAdminClient } from "@/lib/supabase/admin";
import { HEALTH_COLS, healthChanges, type HealthRow } from "@/lib/health-check";
import { addHealthCheck } from "@/lib/health-check-data";
import { notify } from "@/lib/notify-onsite";

/** Step 1: PAR-Q+ health screening. The database works out the screening level from these answers. */
export async function saveIntakeHealth(input: IntakeHealthInput): Promise<ActionResult> {
  const me = await requireRole("client");
  const parsed = intakeHealthSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const h = parsed.data;
  if (h.medical_files.some((f) => !f.path.startsWith(`${me.id}/`))) return { ok: false, error: "ไฟล์เอกสารไม่ถูกต้อง" };
  const now = new Date().toISOString();
  const supabase = await createClient();
  // what was on file, so the trainer can see what changed (health-check.ts)
  const { data: prev } = await supabase.from("client_intakes").select(HEALTH_COLS).eq("client_id", me.id).maybeSingle();
  const { error } = await supabase.from("client_intakes").upsert({
    client_id: me.id, parq: h.parq, condition_tags: h.condition_tags, conditions: h.conditions || null, medications: h.medications || null,
    surgeries: h.surgeries || null, pregnant: h.pregnant, injuries: h.injuries, medical_files: h.medical_files,
    emergency_name: h.emergency_name, emergency_phone: h.emergency_phone, consent_at: now, health_done_at: now,
  });
  if (error) return { ok: false, error: error.message };
  // saved = checked today: log it (first answers, or what changed), and close a coach's request to update
  const before = prev as unknown as HealthRow | null;
  const changes = healthChanges(before, { ...h, condition_tags: h.condition_tags, conditions: h.conditions || null, medications: h.medications || null, surgeries: h.surgeries || null, health_done_at: now } as HealthRow);
  const admin = createAdminClient();
  await admin.from("client_intakes").update({ health_confirmed_at: now, health_ask_at: null, health_ask_by: null, health_ask_note: null }).eq("client_id", me.id);
  await addHealthCheck({ client_id: me.id, kind: !before?.health_done_at ? "done" : changes.length ? "update" : "confirm", by_role: "client", by_id: me.id, changes });
  if (before?.health_ask_by) notify({ userId: before.health_ask_by, kind: "onsite", title: "ลูกค้าอัปเดตข้อมูลสุขภาพแล้ว", body: changes.length ? changes.slice(0, 3).join(" · ") : "ไม่มีอะไรเปลี่ยน", link: "/trainer/onsite", key: `health-upd:${me.id}:${now}` });
  // the health consent + disclaimer, recorded once per version (and again after a withdrawal)
  const { data: given } = await supabase.from("consents").select("id").eq("user_id", me.id).eq("kind", "health").eq("version", LEGAL.health.version).is("withdrawn_at", null).limit(1);
  if (!given?.length) {
    const { error: cErr } = await supabase.rpc("record_consents", { p_items: intakeConsents(), p_source: "intake", p_user_agent: await userAgent() });
    if (cErr) return { ok: false, error: `บันทึกความยินยอมไม่สำเร็จ: ${cErr.message}` };
  }
  revalidatePath("/client", "layout");
  return { ok: true };
}

/** Step 2: body, goals, schedule, food */
export async function saveIntakeGoals(input: IntakeGoalsInput): Promise<ActionResult> {
  const me = await requireRole("client");
  const parsed = intakeGoalsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("client_intakes").upsert({
    client_id: me.id, ...g, allergy_other: g.allergy_other || null, dislikes: g.dislikes || null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client", "layout");
  return { ok: true };
}

/** Send to the coach; heart / chest pain / dizziness / doctor answers hold the plan until clearance */
export async function submitIntake(): Promise<ActionResult & { status?: string }> {
  const me = await requireRole("client");
  const supabase = await createClient();
  const { data: status, error } = await supabase.rpc("submit_intake");
  if (error) return { ok: false, error: error.message };
  const coach = await getMyCoach(me.id);
  if (coach)
    await supabase.from("messages").insert({
      relationship_id: coach.id, sender_id: me.id,
      body: status === "clearance"
        ? "ส่งแบบประเมินสุขภาพและเป้าหมายแล้วครับ/ค่ะ (ระบบแจ้งว่าต้องมีใบรับรองแพทย์ก่อนเริ่มฝึก)"
        : "ส่งแบบประเมินสุขภาพและเป้าหมายแล้วครับ/ค่ะ รอโค้ชจัดแผน",
    });
  revalidatePath("/client", "layout");
  return { ok: true, status: String(status) };
}

/** Coach approves; for a held intake the coach confirms the medical clearance was received */
export async function approveIntake(formData: FormData) {
  const clientId = String(formData.get("client_id"));
  const clearance = formData.get("clearance_received") === "on";
  const { trainer, relationship } = await requireMyClient(clientId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_intake", { p_client: clientId, p_clearance_received: clearance });
  if (error) return;
  await supabase.from("messages").insert({
    relationship_id: relationship.id, sender_id: trainer.id,
    body: clearance ? "โค้ชได้รับใบรับรองแพทย์แล้ว และอนุมัติแบบประเมินแล้วครับ เดี๋ยวจัดแผนให้" : "โค้ชตรวจแบบประเมินแล้วครับ เดี๋ยวจัดแผนให้",
  });
  revalidatePath(`/trainer/clients/${clientId}`, "layout");
  revalidatePath("/trainer");
}
