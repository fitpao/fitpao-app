"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireGymStaff } from "@/lib/gym-data";
import { getSwitches } from "@/lib/switches";
import { MAX_GYM_QUESTS } from "@/lib/quests";

const BACK = "/gym/quests";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(message: string, isError = false): never {
  redirect(`${BACK}?${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}

/** the gym's own quest: "check in N times this month → a free day pass / a discount at our counter" (owner only) */
export async function gymSaveQuest(formData: FormData) {
  const { me, gym } = await requireGymStaff({ owner: true });
  if (!(await getSwitches()).quests) back("ภารกิจยังไม่เปิดให้บริการ", true);
  const target = Number(formData.get("target"));
  const kind = String(formData.get("reward_kind") ?? "");
  const pct = Number(formData.get("pct"));
  if (!Number.isInteger(target) || target < 3 || target > 20) back("จำนวนครั้ง 3–20", true);
  if (kind !== "daypass" && kind !== "discount") back("เลือกรางวัล", true);
  if (kind === "discount" && (!Number.isInteger(pct) || pct < 5 || pct > 50)) back("ส่วนลด 5–50%", true);
  const db = createAdminClient();
  const { count } = await db.from("quests").select("id", { count: "exact", head: true }).eq("gym_id", gym.id).eq("active", true);
  if ((count ?? 0) >= MAX_GYM_QUESTS) back(`เปิดภารกิจของยิมได้พร้อมกัน ${MAX_GYM_QUESTS} ภารกิจ ปิดภารกิจเก่าก่อน`, true);
  const name = gym.name.slice(0, 40);
  const label = kind === "daypass" ? `บัตรเข้ายิมฟรี 1 วันที่${name}` : `ส่วนลด ${pct}% บัตรเข้ายิมครั้งถัดไปที่${name}`;
  const { error } = await db.from("quests").insert({
    kind: "gym", title: `ขาประจำ${name}`.slice(0, 60), description: `เช็คอินที่${name} ${target} ครั้งในเดือนนี้`, metric: "gym_visits", target, period: "month", xp: 30,
    gym_id: gym.id, reward_kind: kind, reward_label: label.slice(0, 100), active: true, created_by: me.id,
  });
  if (error) back("บันทึกไม่สำเร็จ", true);
  revalidatePath(BACK);
  back("เปิดภารกิจของยิมแล้ว ลูกค้าที่เปิดภารกิจจะเห็นในหน้า “ภารกิจ”");
}

export async function gymToggleQuest(formData: FormData) {
  const { gym } = await requireGymStaff({ owner: true });
  const id = String(formData.get("quest_id") ?? "");
  if (!UUID.test(id)) back("ไม่พบภารกิจ", true);
  const db = createAdminClient();
  const { data: q } = await db.from("quests").select("id, active").eq("id", id).eq("gym_id", gym.id).maybeSingle();
  if (!q) back("ไม่พบภารกิจของยิมนี้", true);
  if (!q.active) {
    const { count } = await db.from("quests").select("id", { count: "exact", head: true }).eq("gym_id", gym.id).eq("active", true);
    if ((count ?? 0) >= MAX_GYM_QUESTS) back(`เปิดพร้อมกันได้ ${MAX_GYM_QUESTS} ภารกิจ`, true);
  }
  await db.from("quests").update({ active: !q.active, updated_at: new Date().toISOString() }).eq("id", id);
  revalidatePath(BACK);
  back(q.active ? "ปิดภารกิจแล้ว รางวัลที่ลูกค้าได้ไปแล้วยังใช้ได้จนหมดอายุ" : "เปิดภารกิจแล้ว");
}
