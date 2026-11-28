"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { HEALTH_COLS, healthState, type HealthRow } from "@/lib/health-check";
import { addHealthCheck } from "@/lib/health-check-data";
import { notify } from "@/lib/notify-onsite";
import { todayISO } from "@/lib/dates";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const T = "/trainer/onsite";
const back = (path: string, msg: string, error = false): never => redirect(`${path}?${error ? "error" : "ok"}=${encodeURIComponent(msg)}`);

/** the trainer's own booked session and the client's health answers */
async function sessionAndHealth(formData: FormData) {
  const me = await requireRole("trainer");
  const id = String(formData.get("session_id") ?? "");
  const db = createAdminClient();
  const { data: s } = await db.from("onsite_sessions").select("id, trainer_id, client_id, status").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!s || s.trainer_id !== me.id || s.status !== "booked") back(T, "ทำรายการกับนัดนี้ไม่ได้", true);
  const { data: row } = await db.from("client_intakes").select(HEALTH_COLS).eq("client_id", s!.client_id).maybeSingle();
  return { me, db, s: s!, row: row as unknown as HealthRow | null };
}

/** the client said nothing has changed since last time (recorded with this session) */
export async function trainerHealthConfirm(formData: FormData) {
  const { me, db, s, row } = await sessionAndHealth(formData);
  const st = healthState(row);
  if (!st.done) back(T, "ลูกค้ายังไม่ได้ทำแบบประเมินสุขภาพ", true);
  if (st.asked) back(T, "รอลูกค้าอัปเดตข้อมูลสุขภาพในแอปก่อน", true);
  if (st.expired) back(T, "ครบ 12 เดือนแล้ว ให้ลูกค้าทบทวนคำตอบเดิมในแอป", true);
  await db.from("client_intakes").update({ health_confirmed_at: new Date().toISOString() }).eq("client_id", s.client_id);
  await addHealthCheck({ client_id: s.client_id, kind: "confirm", by_role: "trainer", by_id: me.id, session_id: s.id });
  revalidatePath(T);
  back(T, "บันทึกแล้ว: ลูกค้าแจ้งว่าไม่มีอะไรเปลี่ยน");
}

/** the client mentioned something new: they update it in the app (their own words); check-in waits until then */
export async function trainerHealthAsk(formData: FormData) {
  const { me, db, s, row } = await sessionAndHealth(formData);
  if (!healthState(row).done) back(T, "ลูกค้ายังไม่ได้ทำแบบประเมินสุขภาพ", true);
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  const now = new Date().toISOString();
  await db.from("client_intakes").update({ health_ask_at: now, health_ask_by: me.id, health_ask_note: note || null }).eq("client_id", s.client_id);
  await addHealthCheck({ client_id: s.client_id, kind: "ask", by_role: "trainer", by_id: me.id, session_id: s.id, changes: note ? [note] : [] });
  notify({ userId: s.client_id, kind: "onsite", title: "โค้ชขอให้อัปเดตข้อมูลสุขภาพ", body: `${note ? `เรื่อง: ${note} · ` : ""}คำตอบเดิมอยู่ครบ แก้เฉพาะส่วนที่เปลี่ยน แล้วกดบันทึก ก่อนเริ่มเทรน`, link: "/client/intake", key: `health-ask:${s.client_id}:${now}` });
  revalidatePath(T);
  back(T, "ส่งคำขอให้ลูกค้าอัปเดตในแอปแล้ว");
}

/** the client reviewed their saved answers and they still hold (after 12 months, or after a coach asked) */
export async function clientHealthConfirm(formData: FormData) {
  const me = await requireRole("client");
  const asked = String(formData.get("back") ?? "");
  const path = asked === "/client/onsite" || asked === "/client" ? asked : "/client/intake";
  const db = createAdminClient();
  const { data: row } = await db.from("client_intakes").select(HEALTH_COLS).eq("client_id", me.id).maybeSingle();
  if (!healthState(row as unknown as HealthRow | null).done) back(path, "ทำแบบประเมินสุขภาพก่อน", true);
  const asker = (row as unknown as HealthRow).health_ask_by;
  await db.from("client_intakes").update({ health_confirmed_at: new Date().toISOString(), health_ask_at: null, health_ask_by: null, health_ask_note: null }).eq("client_id", me.id);
  await addHealthCheck({ client_id: me.id, kind: "confirm", by_role: "client", by_id: me.id });
  if (asker) notify({ userId: asker, kind: "onsite", title: "ลูกค้ายืนยันข้อมูลสุขภาพแล้ว", body: "ทบทวนแล้ว ไม่มีอะไรเปลี่ยน", link: T, key: `health-ok:${me.id}:${Date.now()}` });
  revalidatePath("/client", "layout");
  revalidatePath(T);
  back(path, "ยืนยันแล้ว ข้อมูลเดิมยังใช้ได้");
}

/**
 * PAR-Q+ asked for a doctor's clearance and the trainer has seen the original (paper, or on the client's phone):
 * record it so training can start. The app keeps no copy for a trainer at the gym. Allowed for a trainer with a paid
 * pack still running with the client (same rule as is_onsite_trainer_of); the online coach does it when approving.
 */
export async function trainerClearance(formData: FormData) {
  const me = await requireRole("trainer");
  const clientId = String(formData.get("client_id") ?? "");
  const asked = String(formData.get("back") ?? "");
  const path = UUID.test(clientId) && asked === `${T}/clients/${clientId}` ? asked : T;
  if (!UUID.test(clientId)) back(path, "ไม่พบลูกค้า", true);
  const db = createAdminClient();
  const { data: packs } = await db.from("session_packs").select("sessions, refunded_sessions").eq("trainer_id", me.id).eq("client_id", clientId).eq("status", "paid").gte("expires_on", todayISO());
  if (!(packs ?? []).some((k) => k.refunded_sessions < k.sessions)) back(path, "บันทึกได้เฉพาะลูกค้าที่มีแพ็กกับคุณ", true);
  const { data: row } = await db.from("client_intakes").select(HEALTH_COLS).eq("client_id", clientId).maybeSingle();
  const r = row as unknown as HealthRow | null;
  if (!healthState(r).clearance) back(path, "ไม่ต้องใช้ใบรับรองแพทย์ หรือบันทึกไว้แล้ว", true);
  // held for clearance: back to waiting for the plan (the planner approves it)
  await db.from("client_intakes").update({ clearance_received_at: new Date().toISOString(), ...(r?.status === "clearance" ? { status: "submitted" } : {}) }).eq("client_id", clientId);
  await addHealthCheck({ client_id: clientId, kind: "clearance", by_role: "trainer", by_id: me.id, changes: ["ได้รับใบรับรองแพทย์ว่าออกกำลังกายได้ (เทรนเนอร์ดูฉบับจริง)"] });
  notify({ userId: clientId, kind: "onsite", title: "เทรนเนอร์ได้รับใบรับรองแพทย์แล้ว", body: "เริ่มเทรนได้แล้ว ถ้าสุขภาพเปลี่ยน อัปเดตในแบบประเมินได้ทุกเมื่อ", link: "/client/onsite", key: `clearance:${clientId}:${Date.now()}` });
  revalidatePath(T, "layout");
  revalidatePath("/client", "layout");
  back(path, "บันทึกแล้ว เริ่มเทรนได้");
}
