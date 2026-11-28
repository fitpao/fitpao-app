"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { newLineCode, pushSubOk } from "@/lib/remind";
import { sendPush } from "@/lib/push";

/** การแจ้งเตือน (README 6.45): reminder settings, this phone's notifications, and linking LINE */
async function me() {
  const p = await getCurrentProfile();
  if (!p) redirect("/login");
  return p;
}
const pageOf = (role: string) => (role === "trainer" ? "/trainer/notify" : "/client/notify");
const back = (role: string, msg: string, err = false): never => redirect(`${pageOf(role)}?${err ? "error" : "ok"}=${encodeURIComponent(msg)}`);

export async function saveNotifyPrefs(formData: FormData) {
  const p = await me();
  const on = (k: string) => formData.get(k) === "on";
  const { error } = await (await createClient()).from("notify_prefs").upsert({ user_id: p.id, day_before: on("day_before"), two_hours: on("two_hours"), push: on("push"), line: on("line"), updated_at: new Date().toISOString() });
  if (error) back(p.role, "บันทึกไม่สำเร็จ (รัน SQL 20261209010000_care_tools.sql แล้วหรือยัง)", true);
  revalidatePath(pageOf(p.role));
  back(p.role, "บันทึกแล้ว");
}

/** the browser turned notifications on: keep its push address (checked here, written with the server key) */
export async function savePushSubscription(sub: unknown): Promise<{ ok: boolean; error?: string }> {
  const p = await getCurrentProfile();
  if (!p) return { ok: false, error: "ต้องเข้าสู่ระบบ" };
  if (!pushSubOk(sub)) return { ok: false, error: "ข้อมูลจากเบราว์เซอร์ไม่ถูกต้อง" };
  const db = createAdminClient();
  const { count } = await db.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", p.id);
  if ((count ?? 0) >= 10) await db.from("push_subscriptions").delete().eq("user_id", p.id).lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  const { error } = await db.from("push_subscriptions").upsert({ user_id: p.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }, { onConflict: "endpoint" });
  if (error) return { ok: false, error: "บันทึกไม่สำเร็จ" };
  await sendPush(p.id, { title: "เปิดแจ้งเตือนแล้ว", body: "ฟิตเป้าจะเตือนก่อนนัดเทรนที่นี่", link: pageOf(p.role), tag: "push-on" });
  return { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<{ ok: boolean }> {
  const p = await getCurrentProfile();
  if (!p || typeof endpoint !== "string") return { ok: false };
  await createAdminClient().from("push_subscriptions").delete().eq("user_id", p.id).eq("endpoint", endpoint);
  return { ok: true };
}

/** a one-time code (10 minutes) to type in the chat with ฟิตเป้า's LINE account */
export async function makeLineCode(formData: FormData) {
  void formData;
  const p = await me();
  const db = createAdminClient();
  await db.from("line_link_codes").delete().eq("user_id", p.id);
  let code = "";
  for (let i = 0; i < 5 && !code; i++) {
    const c = newLineCode();
    const { error } = await db.from("line_link_codes").insert({ code: c, user_id: p.id, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
    if (!error) code = c;
  }
  if (!code) back(p.role, "ขอรหัสไม่สำเร็จ ลองใหม่อีกครั้ง", true);
  redirect(`${pageOf(p.role)}?code=${code}`);
}

export async function unlinkLine(formData: FormData) {
  void formData;
  const p = await me();
  await createAdminClient().from("line_links").delete().eq("user_id", p.id);
  revalidatePath(pageOf(p.role));
  back(p.role, "ยกเลิกการเชื่อม LINE แล้ว");
}
