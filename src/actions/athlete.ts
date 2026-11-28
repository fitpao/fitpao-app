"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireMyClient, requireRole } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { MARKER_MAX, type Marker } from "@/lib/athlete";
import { bpSchema, firstIssue, labSchema, medNoteSchema, medSchema, type BpInput, type LabInput, type MedInput } from "@/lib/validators";
import type { ActionResult } from "./workouts";
import { ATHLETE_OFF_MESSAGE } from "@/lib/features";
import { athleteEnabled } from "@/lib/switches";

/** Admin switch: nothing new is recorded while the athlete section is off (deleting your own entries still works) */
const off = async (): Promise<ActionResult | null> => ((await athleteEnabled()) ? null : { ok: false, error: ATHLETE_OFF_MESSAGE });
const NOT_ATHLETE = "บันทึกใหม่ได้เมื่อมีแพ็กเกจนักกีฬาที่ใช้งานอยู่";
const friendly = (msg: string) => (/row-level security/.test(msg) ? NOT_ATHLETE : msg);
const refresh = () => {
  revalidatePath("/client", "layout");
  revalidatePath("/trainer", "layout");
};

// ---------- client: blood tests ----------
export async function saveLab(input: LabInput): Promise<ActionResult> {
  const closed = await off();
  if (closed) return closed;
  const me = await requireRole("client");
  const parsed = labSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const l = parsed.data;
  if (l.test_date > todayISO()) return { ok: false, error: "วันที่ตรวจต้องไม่เกินวันนี้" };
  if (l.file_path && !l.file_path.startsWith(`${me.id}/`)) return { ok: false, error: "ไฟล์ไม่ถูกต้อง" };
  for (const [k, v] of Object.entries(l.values) as [Marker, number | null][])
    if (v != null && v > MARKER_MAX[k]) return { ok: false, error: `ค่า ${k.toUpperCase()} สูงผิดปกติ ตรวจหน่วยอีกครั้ง` };
  const row = { test_date: l.test_date, lab_name: l.lab_name || null, note: l.note || null, file_path: l.file_path, ...l.values };
  const supabase = await createClient();
  const { error } = l.id
    ? await supabase.from("lab_results").update(row).eq("id", l.id).eq("client_id", me.id)
    : await supabase.from("lab_results").insert({ ...row, client_id: me.id });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

export async function deleteLab(formData: FormData) {
  const me = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase.from("lab_results").delete().eq("id", String(formData.get("id"))).eq("client_id", me.id).select("file_path").maybeSingle();
  if (data?.file_path) await supabase.storage.from("medical-docs").remove([data.file_path]);
  refresh();
}

// ---------- client: blood pressure ----------
export async function saveBp(input: BpInput): Promise<ActionResult> {
  const closed = await off();
  if (closed) return closed;
  const me = await requireRole("client");
  const parsed = bpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (new Date(parsed.data.measured_at).getTime() > Date.now() + 10 * 60_000) return { ok: false, error: "เวลาที่วัดต้องไม่เกินตอนนี้" };
  const supabase = await createClient();
  const { error } = await supabase.from("bp_logs").insert({ ...parsed.data, note: parsed.data.note || null, client_id: me.id });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

export async function deleteBp(formData: FormData) {
  const me = await requireRole("client");
  const supabase = await createClient();
  await supabase.from("bp_logs").delete().eq("id", String(formData.get("id"))).eq("client_id", me.id);
  refresh();
}

// ---------- client: own prescriptions (the platform never suggests drugs or doses) ----------
export async function saveMed(input: MedInput): Promise<ActionResult> {
  const closed = await off();
  if (closed) return closed;
  const me = await requireRole("client");
  const parsed = medSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const m = parsed.data;
  const row = {
    name: m.name, dose: m.dose || null, frequency: m.frequency || null, route: m.route, start_date: m.start_date,
    end_date: m.end_date, prescriber: m.prescriber || null, note: m.note || null,
  };
  const supabase = await createClient();
  const { error } = m.id
    ? await supabase.from("med_entries").update(row).eq("id", m.id).eq("client_id", me.id)
    : await supabase.from("med_entries").insert({ ...row, client_id: me.id });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

export async function deleteMed(formData: FormData) {
  const me = await requireRole("client");
  const supabase = await createClient();
  await supabase.from("med_entries").delete().eq("id", String(formData.get("id"))).eq("client_id", me.id);
  refresh();
}

// ---------- both: comments on a prescription entry ----------
/** The coach comments (optionally asking the client to review it with their doctor); the client replies. */
export async function addMedNote(input: { med_id: string; body: string; ask: boolean }): Promise<ActionResult> {
  const closed = await off();
  if (closed) return closed;
  const parsed = medNoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const uid = auth?.claims?.sub as string | undefined;
  if (!uid) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  const { data: med } = await supabase.from("med_entries").select("id, name, client_id").eq("id", parsed.data.med_id).maybeSingle();
  if (!med) return { ok: false, error: "ไม่พบรายการยา" };
  const coachView = med.client_id !== uid;
  const { error } = await supabase.from("med_notes").insert({
    med_id: med.id, client_id: med.client_id, author_id: uid, body: parsed.data.body, ask: coachView && parsed.data.ask,
  });
  if (error) return { ok: false, error: error.message };
  if (coachView) {
    const { relationship, trainer } = await requireMyClient(med.client_id);
    await supabase.from("messages").insert({
      relationship_id: relationship.id, sender_id: trainer.id,
      body: `โค้ชคอมเมนต์รายการ “${med.name}” ในหน้าสุขภาพนักกีฬา${parsed.data.ask ? " และขอให้ตรวจสอบกับแพทย์ผู้สั่งยา" : ""}:\n${parsed.data.body}`,
    });
  }
  refresh();
  return { ok: true };
}

export async function resolveMedNote(formData: FormData) {
  const clientId = String(formData.get("client_id"));
  await requireMyClient(clientId);
  const supabase = await createClient();
  await supabase.from("med_notes").update({ resolved_at: new Date().toISOString() }).eq("id", String(formData.get("id"))).eq("client_id", clientId);
  refresh();
}
