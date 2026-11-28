import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, todayISO } from "@/lib/dates";

/**
 * Chat with the trainer at the gym (README 6.45): who I can chat with there (a paid pack between us, running or ended
 * in the last 30 days, the same rule as gym_chat_open() in the database), with the last message and how many I
 * haven't read. Someone who is also my online coach (or online client) is left out: that chat is in the online thread.
 */
export interface GymChatRow { otherId: string; name: string; threadId: string | null; last: { body: string | null; image_path: string | null; sender_id: string; created_at: string } | null; unread: number }

export async function gymChatList(me: string, role: "client" | "trainer"): Promise<GymChatRow[]> {
  const db = createAdminClient();
  const mine = role === "client" ? "client_id" : "trainer_id";
  const other = role === "client" ? "trainer_id" : "client_id";
  const since = addDays(todayISO(), -30);
  const [{ data: packs }, { data: rels }, { data: threads }] = await Promise.all([
    db.from("session_packs").select(`${other}, expires_on`).eq(mine, me).eq("status", "paid"),
    db.from("coaching_relationships").select(other).eq(mine, me).eq("status", "active"),
    db.from("gym_threads").select(`id, ${other}`).eq(mine, me),
  ]);
  const online = new Set((rels ?? []).map((r) => (r as Record<string, string>)[other]));
  const ids = [...new Set((packs ?? []).filter((k) => !k.expires_on || (k.expires_on as string) >= since).map((k) => (k as Record<string, string>)[other]))].filter((id) => !online.has(id));
  if (!ids.length) return [];
  const threadOf = new Map((threads ?? []).map((t) => [(t as Record<string, string>)[other], (t as { id: string }).id]));
  const threadIds = ids.map((id) => threadOf.get(id)).filter(Boolean) as string[];
  const [{ data: names }, { data: msgs }] = await Promise.all([
    db.from("profiles").select("id, full_name").in("id", ids),
    threadIds.length ? db.from("gym_messages").select("thread_id, body, image_path, sender_id, created_at, read_at").in("thread_id", threadIds).order("created_at", { ascending: false }).limit(400) : Promise.resolve({ data: [] }),
  ]);
  const nameOf = new Map((names ?? []).map((p) => [p.id as string, p.full_name as string]));
  const all = (msgs ?? []) as { thread_id: string; body: string | null; image_path: string | null; sender_id: string; created_at: string; read_at: string | null }[];
  return ids
    .map((id) => {
      const t = threadOf.get(id) ?? null;
      const m = t ? all.filter((x) => x.thread_id === t) : [];
      return { otherId: id, name: nameOf.get(id) ?? "", threadId: t, last: m[0] ?? null, unread: m.filter((x) => x.sender_id !== me && !x.read_at).length };
    })
    .sort((a, b) => (b.last?.created_at ?? "").localeCompare(a.last?.created_at ?? "") || a.name.localeCompare(b.name, "th"));
}
