import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * LINE (README 6.45): reminders and booking news in the person's LINE chat with ฟิตเป้า's LINE Official Account
 * (Messaging API). Set LINE_CHANNEL_ACCESS_TOKEN and LINE_CHANNEL_SECRET, point the channel's webhook to
 * {site}/api/line/webhook, and set NEXT_PUBLIC_LINE_ADD_URL (the "add friend" link, e.g. https://lin.ee/xxxx).
 * Without them nothing is sent. Each push counts toward the LINE plan's monthly messages.
 */
export const lineReady = () => !!(process.env.LINE_CHANNEL_ACCESS_TOKEN && process.env.LINE_CHANNEL_SECRET);

async function call(path: "push" | "reply", body: unknown) {
  const r = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) console.error("[line]", path, r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

const text = (s: string) => ({ type: "text", text: s.slice(0, 4900) });

/** a message to one person, if they linked LINE */
export async function sendLine(userId: string, n: { title: string; body?: string; link?: string }, site?: string) {
  if (!lineReady()) return false;
  const { data } = await createAdminClient().from("line_links").select("line_user_id").eq("user_id", userId).maybeSingle();
  if (!data) return false;
  const url = n.link && site ? `\n${site.replace(/\/$/, "")}${n.link}` : "";
  return call("push", { to: data.line_user_id, messages: [text(`${n.title}${n.body ? `\n${n.body}` : ""}${url}`)] });
}

export const lineReply = (replyToken: string, s: string) => (lineReady() ? call("reply", { replyToken, messages: [text(s)] }) : Promise.resolve(false));
