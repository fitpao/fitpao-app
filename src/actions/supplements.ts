"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { notify } from "@/lib/notify-onsite";
import { addDays, todayISO } from "@/lib/dates";
import { isRestricted, restrictedMessage, SUPP_DAYS, TIMING } from "@/lib/supps";
import { athleteEnabled } from "@/lib/switches";
import { firstIssue, supplementSchema, type SupplementInput } from "@/lib/validators";
import type { ActionResult } from "./workouts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const paths = (clientId: string) => {
  revalidatePath(`/trainer/clients/${clientId}`, "layout");
  revalidatePath(`/trainer/onsite/clients/${clientId}`);
  revalidatePath("/trainer");
  revalidatePath("/client", "layout");
};

/**
 * One list for both sides (README 6.26): whoever writes the meal plan writes the supplements too: the online coach,
 * or a trainer at the gym while no online package is running (database: can_plan_meals; RLS checks again).
 */
async function writer(clientId: string) {
  const trainer = await requireRole("trainer");
  if (!UUID.test(clientId)) return null;
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_plan_meals", { p_client: clientId });
  if (!ok) return null;
  const { data: rel } = await supabase.from("coaching_relationships").select("id").eq("trainer_id", trainer.id).eq("client_id", clientId).eq("status", "active").maybeSingle();
  return { trainer, supabase, relationshipId: (rel?.id as string | undefined) ?? null };
}

/** Recommend an over-the-counter supplement (drugs and hormones are refused here and in the database) */
export async function addSupplement(input: SupplementInput & { notify: boolean }): Promise<ActionResult> {
  const parsed = supplementSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const s = parsed.data;
  if (isRestricted(s.name, s.dose, s.note)) return { ok: false, error: restrictedMessage(await athleteEnabled()) };
  const w = await writer(s.client_id);
  if (!w) return { ok: false, error: "คุณแนะนำอาหารเสริมให้ลูกค้ารายนี้ไม่ได้ (ลูกค้ายังไม่ได้ซื้อแพ็กเกจ หรือมีโค้ชออนไลน์ดูแลเรื่องอาหารอยู่)" };
  const { trainer, supabase, relationshipId } = w;
  const { error } = await supabase.from("supplements").insert({
    trainer_id: trainer.id, client_id: s.client_id, name: s.name, dose: s.dose, timing: s.timing, days: s.days, note: s.note || null,
  });
  if (error) return { ok: false, error: error.message.includes("supplements_otc_only") ? restrictedMessage(await athleteEnabled()) : error.message };
  if (input.notify) {
    const body = `${relationshipId ? "โค้ช" : "เทรนเนอร์"}เพิ่มอาหารเสริม: ${s.name} ${s.dose} (${TIMING[s.timing]} · ${SUPP_DAYS[s.days]})${s.note ? `\n${s.note}` : ""}\nติ๊กในเช็กลิสต์ที่หน้าอาหารเสริมเมื่อทานแล้ว`;
    // the online coach tells the client in chat; a trainer at the gym has no chat with them, so it goes to their notices
    if (relationshipId) await supabase.from("messages").insert({ relationship_id: relationshipId, sender_id: trainer.id, body });
    else notify({ userId: s.client_id, kind: "onsite", title: "อาหารเสริมใหม่", body, link: "/client/supplements", key: `supp:${s.client_id}:${Date.now()}` });
  }
  paths(s.client_id);
  return { ok: true };
}

export async function setSupplementActive(formData: FormData) {
  const id = String(formData.get("supplement_id"));
  const clientId = String(formData.get("client_id"));
  const w = await writer(clientId);
  if (!w) return;
  await w.supabase.from("supplements").update({ active: formData.get("active") === "true" }).eq("id", id).eq("client_id", clientId);
  paths(clientId);
}

/** Delete only a mistake nobody ticked yet; otherwise stop it so the history stays */
export async function deleteSupplement(formData: FormData) {
  const id = String(formData.get("supplement_id"));
  const clientId = String(formData.get("client_id"));
  const w = await writer(clientId);
  if (!w) return;
  const { supabase } = w;
  const { count } = await supabase.from("supplement_logs").select("supplement_id", { count: "exact", head: true }).eq("supplement_id", id);
  if (count) await supabase.from("supplements").update({ active: false }).eq("id", id).eq("client_id", clientId);
  else await supabase.from("supplements").delete().eq("id", id).eq("client_id", clientId);
  paths(clientId);
}

/** Client ticks (or unticks) one supplement for a day: today or up to 7 days back */
export async function setSupplementTaken(supplementId: string, date: string, taken: boolean): Promise<ActionResult> {
  const me = await requireRole("client");
  const today = todayISO();
  if (date > today || date < addDays(today, -7)) return { ok: false, error: "บันทึกได้เฉพาะ 7 วันล่าสุด" };
  const supabase = await createClient();
  const { error } = taken
    ? await supabase.from("supplement_logs").upsert({ supplement_id: supplementId, client_id: me.id, log_date: date }, { onConflict: "supplement_id,log_date", ignoreDuplicates: true })
    : await supabase.from("supplement_logs").delete().eq("supplement_id", supplementId).eq("log_date", date);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/client", "layout");
  return { ok: true };
}
