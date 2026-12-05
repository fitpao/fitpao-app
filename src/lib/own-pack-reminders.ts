import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayISO, addDays } from "@/lib/dates";
import { notify } from "@/lib/notify-onsite";
import { LOW_SESSIONS, packState, SOON_DAYS, type OwnPack } from "@/lib/own-packs";

/**
 * Daily (api/cron/daily, README 6.71): packages of the trainer's own members that are about to end → remind the trainer
 * to ask about renewing (and the member, if they're in the app). Once per package per week at most.
 */
export async function sendOwnPackReminders() {
  const db = createAdminClient();
  const today = todayISO();
  const { data, error } = await db.from("own_packs")
    .select("id, trainer_id, client_id, member_name, title, status, sessions, used, starts_on, expires_on, reminded_at")
    .eq("status", "active").or(`expires_on.lte.${addDays(today, SOON_DAYS)},sessions.not.is.null`)
    .or(`reminded_at.is.null,reminded_at.lt.${new Date(Date.now() - 7 * 86_400_000).toISOString()}`).limit(1000);
  if (error) return { skipped: error.message };
  let sent = 0;
  for (const k of (data ?? []) as (OwnPack & { trainer_id: string; client_id: string | null; member_name: string; title: string })[]) {
    const st = packState(k, today);
    if (!st.renewSoon) continue;
    const what = st.left != null && st.left <= LOW_SESSIONS ? `เหลือ ${st.left} ครั้ง` : `หมดอายุอีก ${st.daysLeft} วัน`;
    notify({ userId: k.trainer_id, kind: "own_pack_soon", title: `${k.member_name} แพ็กใกล้หมด`, body: `${k.title} · ${what} ชวนต่ออายุได้เลย`, link: `/trainer/members/${k.id}`, key: `own-soon:${k.id}:${today}` });
    if (k.client_id) notify({ userId: k.client_id, kind: "own_pack_soon", title: "แพ็กเทรนกับโค้ชใกล้หมด", body: `${k.title} · ${what}`, link: "/client/forms", key: `own-soon:${k.id}:${today}:c` });
    await db.from("own_packs").update({ reminded_at: new Date().toISOString() }).eq("id", k.id);
    sent++;
  }
  return { sent };
}
