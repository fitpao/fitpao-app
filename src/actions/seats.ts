"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, audit } from "@/lib/admin";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getSwitches } from "@/lib/switches";
import { ensureOrigin, takeSeat } from "@/lib/seats";
import { notify } from "@/lib/notify-onsite";

/** สมาชิกเทรนเนอร์ V2 (README 6.68): the coach invites a client of theirs to connect; the client confirms; either ends it */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(path: string, msg: string, err = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${err ? "error" : "ok"}=${encodeURIComponent(msg)}`);
}

export async function inviteToConnect(formData: FormData) {
  const me = await requireRole("trainer");
  const clientId = String(formData.get("client_id") ?? "");
  const page = `/trainer/clients/${UUID.test(clientId) ? clientId : ""}`;
  if (!(await getSwitches()).trainer_v2 || !UUID.test(clientId)) back("/trainer", "ยังไม่เปิดใช้", true);
  // the coach's active online client only (asked as the trainer: the database checks)
  const { data: mine } = await (await createClient()).rpc("is_trainer_of", { p_client: clientId });
  if (!mine) back("/trainer", "ไม่ใช่ลูกค้าออนไลน์ของคุณ", true);
  const origin = await ensureOrigin(me.id, clientId, "coach_invite");
  if (origin !== "byo") back(page, origin === "review" ? "ลูกค้ารายนี้รอแอดมินตรวจที่มา (เคยซื้อผ่านแพลตฟอร์ม) ยังเชื่อมเป็นลูกค้าของคุณไม่ได้" : "ลูกค้าจากแพลตฟอร์มใช้สิทธิ์ตามแพ็กที่ซื้อ ไม่ใช้ที่นั่งของคุณ", true);
  const c = await takeSeat(me.id, clientId, "connected");
  if (!c.ok) back(page, c.error, true);
  if (c.status === "reserved") notify({ userId: clientId, kind: "connect", title: `${me.full_name || "โค้ช"} ขอเชื่อมแอปกับคุณ`, body: "ยืนยันภายใน 7 วัน แล้วรับโปรแกรมและแผนอาหารในแอปได้โดยไม่ต้องซื้อแพ็กเกจ", link: "/client/connect", key: `connect:${me.id}:${clientId}:${Date.now()}` });
  revalidatePath(page);
  back(page, c.status === "active" ? "เชื่อมแอปอยู่แล้ว" : "ส่งคำขอเชื่อมแอปแล้ว รอลูกค้ายืนยัน (กันที่ไว้ 7 วัน)");
}

export async function endConnection(formData: FormData) {
  const me = await requireRole("trainer");
  const clientId = String(formData.get("client_id") ?? "");
  if (!UUID.test(clientId)) back("/trainer", "ไม่พบลูกค้า", true);
  await createAdminClient().rpc("archive_seat", { p_trainer: me.id, p_client: clientId, p_kind: "connected" });
  revalidatePath(`/trainer/clients/${clientId}`);
  back(`/trainer/clients/${clientId}`, "ยกเลิกการเชื่อมแอปแล้ว ประวัติยังอยู่ ส่งของใหม่ได้เมื่อลูกค้าซื้อแพ็กเกจหรือเชื่อมใหม่");
}

/** the client says yes to their coach's request (or no) */
export async function answerConnection(formData: FormData) {
  const me = await requireRole("client");
  const trainerId = String(formData.get("trainer_id") ?? "");
  if (!UUID.test(trainerId)) back("/client/connect", "ไม่พบคำขอ", true);
  const db = createAdminClient();
  if (formData.get("answer") === "yes") {
    const { data } = await db.rpc("confirm_seat", { p_trainer: trainerId, p_client: me.id });
    if (!data) back("/client/connect", "คำขอนี้หมดอายุแล้ว ให้โค้ชส่งใหม่", true);
    notify({ userId: trainerId, kind: "connect", title: `${me.full_name || "ลูกค้า"} ยืนยันเชื่อมแอปแล้ว`, link: `/trainer/clients/${me.id}`, key: `connected:${trainerId}:${me.id}` });
    revalidatePath("/client", "layout");
    back("/client", "เชื่อมแอปกับโค้ชแล้ว");
  }
  await db.rpc("archive_seat", { p_trainer: trainerId, p_client: me.id, p_kind: "connected" });
  back("/client", "ปฏิเสธคำขอแล้ว");
}

/** the admin decides where a pair in review came from (audited; the trainer can't) */
export async function adminSetOrigin(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const t = String(formData.get("trainer_id") ?? ""), c = String(formData.get("client_id") ?? "");
  const origin = String(formData.get("origin") ?? "");
  if (!UUID.test(t) || !UUID.test(c) || !["byo", "marketplace"].includes(origin)) back("/admin/trainer-v2", "ข้อมูลไม่ครบ", true);
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  await db.from("trainer_client_origins").update({ origin, decided_by: admin.id, updated_at: new Date().toISOString() }).eq("trainer_id", t).eq("client_id", c).eq("origin", "review");
  await db.from("trainer_client_origin_events").insert({ trainer_id: t, client_id: c, kind: "admin_set", origin, detail: { note }, actor: admin.id });
  // money held while the origin was unknown gets the fee of this decision and is released (README 6.70)
  const { data: n, error } = await db.rpc("resolve_review", { p_trainer: t, p_client: c });
  await audit(db, admin.id, "set_origin", "user", c, { trainer_id: t, origin, note, released_orders: n ?? 0 });
  if (error && !/does not exist|schema cache/.test(error.message)) back("/admin/trainer-v2", `บันทึกที่มาแล้ว แต่ปล่อยยอดที่พักไว้ไม่สำเร็จ: ${error.message}`, true);
  if (n) notify({ userId: t, kind: "released", title: "ยอดที่รอตรวจที่มาของลูกค้าพร้อมแล้ว", body: `${n} รายการ คิดค่าธรรมเนียม${origin === "byo" ? " 0% (ลูกค้าของคุณ)" : "แบบลูกค้าจากแพลตฟอร์ม"} ถอนได้ตามรอบปกติ`, link: "/trainer/earnings", key: `released:${t}:${c}:${Date.now()}` });
  revalidatePath("/admin/trainer-v2");
  back("/admin/trainer-v2", n ? `บันทึกที่มาแล้ว ปล่อยยอดที่พักไว้ ${n} รายการ` : "บันทึกที่มาแล้ว");
}
