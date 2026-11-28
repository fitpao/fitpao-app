"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { addDays } from "@/lib/dates";
import { bangkok } from "@/lib/onsite";
import { SEASON_METRICS } from "@/lib/quests";
import { notify } from "@/lib/notify-onsite";

const BACK = "/admin/quests";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** a check-in held for impossible travel: count it, or not (audited; the client is told) */
export async function adminDecideVisit(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "visit_id");
  const ok = str(formData, "outcome") === "ok";
  if (!UUID.test(id)) done(BACK, "ไม่พบเช็คอิน", true);
  const { data: v } = await db.from("gym_visits").select("id, client_id, method, day, flag, gym:gyms(name)").eq("id", id).eq("status", "flagged").maybeSingle();
  if (!v) done(BACK, "รายการนี้ถูกตัดสินไปแล้ว", true);
  let status = ok ? "ok" : "void";
  if (ok && v.method === "gps") {
    // a location check-in still needs training that day to count
    const day = v.day as string;
    const [{ count: w }, { count: s }] = await Promise.all([
      db.from("workout_checkins").select("workout_id", { count: "exact", head: true }).eq("client_id", v.client_id).gte("completed_at", `${day}T00:00:00+07:00`).lt("completed_at", `${addDays(day, 1)}T00:00:00+07:00`),
      db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("client_id", v.client_id).eq("status", "done").gte("starts_at", `${day}T00:00:00+07:00`).lt("starts_at", `${addDays(day, 1)}T00:00:00+07:00`),
    ]);
    if (!(w ?? 0) && !(s ?? 0)) status = "pending";
  }
  const { data } = await db.from("gym_visits").update({ status, reviewed_at: new Date().toISOString(), reviewed_by: admin.id }).eq("id", id).eq("status", "flagged").select("id");
  if (!data?.length) done(BACK, "รายการนี้ถูกตัดสินไปแล้ว", true);
  await audit(db, admin.id, ok ? "visit_ok" : "visit_void", "visit", id, { flag: v.flag });
  const gym = ((Array.isArray(v.gym) ? v.gym[0] : v.gym) as { name: string } | null)?.name ?? "ยิม";
  notify({ userId: v.client_id as string, kind: "quest", title: ok ? `นับเช็คอิน${gym}แล้ว` : `ไม่นับเช็คอิน${gym}`, body: ok ? "ทีมงานตรวจแล้ว" : "ทีมงานตรวจแล้วว่าการเดินทางระหว่างยิมเร็วผิดปกติ ถ้าคิดว่าผิดพลาด ติดต่อทีมงานได้", link: "/client/quests?tab=history", key: `visit:${id}` });
  revalidatePath("/admin", "layout");
  done(BACK, ok ? "นับเช็คอินนี้แล้ว" : "ไม่นับเช็คอินนี้");
}

export async function adminToggleQuest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "quest_id");
  if (!UUID.test(id)) done(BACK, "ไม่พบภารกิจ", true);
  const { data: q } = await db.from("quests").select("id, active, title").eq("id", id).maybeSingle();
  if (!q) done(BACK, "ไม่พบภารกิจ", true);
  await db.from("quests").update({ active: !q.active, updated_at: new Date().toISOString() }).eq("id", id);
  await audit(db, admin.id, q.active ? "quest_off" : "quest_on", "quest", id, { title: q.title });
  revalidatePath(BACK);
  done(BACK, q.active ? "ปิดภารกิจแล้ว (ที่สำเร็จไปแล้วยังนับ XP)" : "เปิดภารกิจแล้ว");
}

/** a seasonal quest from real activity only (check-ins, training days); XP only — rewards come from gyms */
export async function adminAddQuest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const title = str(formData, "title");
  const description = str(formData, "description");
  const metric = str(formData, "metric") as keyof typeof SEASON_METRICS;
  const target = Number(str(formData, "target"));
  const xp = Number(str(formData, "xp"));
  const m = SEASON_METRICS[metric];
  if (title.length < 2 || title.length > 60) done(BACK, "ชื่อภารกิจ 2–60 ตัวอักษร", true);
  if (description.length < 2 || description.length > 200) done(BACK, "คำอธิบาย 2–200 ตัวอักษร", true);
  if (!m) done(BACK, "เลือกเงื่อนไข", true);
  if (!Number.isInteger(target) || target < 1 || target > m.max) done(BACK, `จำนวน 1–${m.max}`, true);
  if (!Number.isInteger(xp) || xp < 5 || xp > 200) done(BACK, "XP 5–200", true);
  const { data, error } = await db.from("quests").insert({ kind: "season", title, description, metric, target, period: m.period, xp, active: true, created_by: admin.id }).select("id").single();
  if (error) done(BACK, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "quest_add", "quest", data.id as string, { title, metric, target, xp, day: bangkok(Date.now()).date });
  revalidatePath(BACK);
  done(BACK, "เพิ่มภารกิจแล้ว");
}

/** a sponsor quest: real activity only, the partner's name always shown, the partner's code as the reward */
export async function adminAddSponsorQuest(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const title = str(formData, "title");
  const description = str(formData, "description");
  const metric = str(formData, "metric") as keyof typeof SEASON_METRICS;
  const target = Number(str(formData, "target"));
  const xp = Number(str(formData, "xp"));
  const partner = str(formData, "partner_id");
  const voucher = str(formData, "voucher_id");
  const m = SEASON_METRICS[metric];
  if (title.length < 2 || title.length > 60 || description.length < 2 || description.length > 200) done(BACK, "ชื่อ 2–60 และคำอธิบาย 2–200 ตัวอักษร", true);
  if (!m || !Number.isInteger(target) || target < 1 || target > m.max) done(BACK, "เงื่อนไขหรือจำนวนไม่ถูกต้อง", true);
  if (!Number.isInteger(xp) || xp < 5 || xp > 200) done(BACK, "XP 5–200", true);
  if (!UUID.test(partner)) done(BACK, "เลือกสปอนเซอร์", true);
  let rewardVoucher: string | null = null;
  if (UUID.test(voucher)) {
    const { data: v } = await db.from("vouchers").select("id, partner_id").eq("id", voucher).maybeSingle();
    if (!v || v.partner_id !== partner) done(BACK, "โค้ดรางวัลต้องเป็นของสปอนเซอร์เดียวกัน", true);
    rewardVoucher = v.id as string;
  }
  const { data, error } = await db.from("quests").insert({ kind: "sponsor", title, description, metric, target, period: m.period, xp, partner_id: partner, reward_voucher_id: rewardVoucher, active: true, created_by: admin.id }).select("id").single();
  if (error) done(BACK, "บันทึกไม่สำเร็จ", true);
  await audit(db, admin.id, "sponsor_quest_add", "quest", data.id as string, { title, partner, voucher: rewardVoucher });
  revalidatePath(BACK);
  done(BACK, "เพิ่มภารกิจสปอนเซอร์แล้ว ลูกค้าเห็นป้ายสปอนเซอร์เสมอ");
}
