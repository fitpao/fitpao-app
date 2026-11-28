"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { bangkok } from "@/lib/onsite";
import { POSTURE, bpFlag, improvedTests, readTest } from "@/lib/fitness";
import { notify } from "@/lib/notify-onsite";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(path: string, message: string, isError = false): never {
  redirect(`${path}?${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}

/** the trainer records today's fitness test for a client with a paid pack (once a day; the same trainer may correct it) */
export async function saveFitnessTest(formData: FormData) {
  const me = await requireRole("trainer");
  const clientId = String(formData.get("client_id") ?? "");
  const here = `/trainer/onsite/assess/${clientId}`;
  if (!UUID.test(clientId)) back("/trainer/onsite", "ไม่พบลูกค้า", true);
  const raw = Object.fromEntries(["rhr", "sys", "dia", "pushup", "plank", "reach", "step"].map((k) => [k, String(formData.get(k) ?? "")]));
  let t: ReturnType<typeof readTest>;
  try {
    t = readTest(raw);
  } catch (e) {
    back(here, e instanceof Error ? e.message : "ข้อมูลไม่ถูกต้อง", true);
  }
  // high blood pressure on the screen: no step test today (a general screen, not a diagnosis)
  if (bpFlag(t.sys, t.dia)) t.step = null;
  const posture = formData.getAll("posture").map(String).filter((p) => POSTURE.includes(p));
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000) || null;
  const db = createAdminClient();
  const { count } = await db.from("session_packs").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("trainer_id", me.id).eq("status", "paid");
  if (!count) back("/trainer/onsite", "บันทึกผลได้เฉพาะลูกค้าที่ซื้อแพ็กกับคุณ", true);
  const day = bangkok(Date.now()).date;
  const { data: same } = await db.from("fitness_tests").select("id, trainer_id").eq("client_id", clientId).eq("day", day).maybeSingle();
  if (same && same.trainer_id !== me.id) back(here, "วันนี้มีเทรนเนอร์คนอื่นบันทึกผลให้ลูกค้าคนนี้แล้ว", true);
  const row = { client_id: clientId, trainer_id: me.id, day, ...t, posture, note };
  const { error } = same ? await db.from("fitness_tests").update(row).eq("id", same.id) : await db.from("fitness_tests").insert(row);
  if (error) back(here, "บันทึกไม่สำเร็จ", true);
  const { data: prev } = await db.from("fitness_tests").select("day, pushup, plank, reach, step").eq("client_id", clientId).lt("day", day).order("day", { ascending: false }).limit(1).maybeSingle();
  const up = prev ? improvedTests({ ...prev, reach: prev.reach == null ? null : Number(prev.reach) } as never, { day, ...t }) : [];
  if (!same) notify({ userId: clientId, kind: "fitness", title: up.length ? `ทดสอบสมรรถภาพดีขึ้น: ${up.join(", ")}` : "บันทึกผลทดสอบสมรรถภาพแล้ว", body: "ดูผลเทียบครั้งก่อนได้ที่ เทรนที่ยิม", link: "/client/onsite#fitness", key: `fitness:${clientId}:${day}` });
  revalidatePath(here);
  back(here, up.length ? `บันทึกแล้ว ดีขึ้น: ${up.join(", ")}` : "บันทึกผลแล้ว ลูกค้าเห็นในแอป");
}
