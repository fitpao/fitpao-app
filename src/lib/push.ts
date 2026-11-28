import "server-only";
import { pushHostOk } from "@/lib/remind";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";

/**
 * Notifications on the phone (Web Push, README 6.45). Needs VAPID keys: run `npx web-push generate-vapid-keys` once and
 * set NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto:…). Without them nothing is sent and
 * the app works as before. On iPhone, notifications work once ฟิตเป้า is added to the home screen (iOS 16.4+).
 */
export const pushReady = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let configured = false;
function configure() {
  if (configured || !pushReady()) return pushReady();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:support@${new URL(siteUrl()).hostname}`, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  configured = true;
  return true;
}

/** send to every phone or browser this person turned notifications on for; dead addresses are removed */
export async function sendPush(userId: string, n: { title: string; body?: string; link: string; tag?: string }) {
  if (!configure()) return 0;
  const db = createAdminClient();
  const { data } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId).limit(10);
  let sent = 0;
  for (const s of data ?? []) {
    // only the browsers' own push services (README 6.52): a stored address anywhere else is skipped
    if (!pushHostOk(s.endpoint as string)) continue;
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
        JSON.stringify({ title: n.title, body: n.body ?? "", url: n.link, tag: n.tag }),
        { TTL: 6 * 3600, urgency: "high" },
      );
      sent++;
      await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("[push]", code ?? e);
    }
  }
  return sent;
}
