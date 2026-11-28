import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { one } from "@/lib/one";
import { Avatar, EmptyState, PageHeader, Panel } from "@/components/ui/misc";
import type { Message, Profile } from "@/types/db";
import { getSwitches } from "@/lib/switches";
import { gymChatList } from "@/lib/gym-chat-data";
import { ChatList } from "@/components/chat/chat-list";

export const metadata = { title: "แชท" };

export default async function TrainerChatList() {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();

  const { data: rels } = await supabase
    .from("coaching_relationships")
    .select("id, client_id, client:profiles!coaching_relationships_client_id_fkey(full_name)")
    .eq("trainer_id", trainer.id)
    .eq("status", "active");
  const threads = (rels ?? []).map((r) => ({ ...r, client: one(r.client) as Pick<Profile, "full_name"> | null }));

  // ข้อความล่าสุดของทุกห้อง (production ควรทำเป็น view หรือ RPC ที่คืนแถวล่าสุดต่อห้อง)
  const { data: recent } = await supabase
    .from("messages")
    .select("*")
    .in("relationship_id", threads.length ? threads.map((t) => t.id) : ["00000000-0000-0000-0000-000000000000"])
    .order("created_at", { ascending: false })
    .limit(300);
  const msgs = (recent ?? []) as Message[];

  const rows = threads
    .map((t) => {
      const mine = msgs.filter((m) => m.relationship_id === t.id);
      return {
        ...t,
        last: mine[0] ?? null,
        unread: mine.filter((m) => m.sender_id !== trainer.id && !m.read_at).length,
      };
    })
    .sort((a, b) => (b.last?.created_at ?? "").localeCompare(a.last?.created_at ?? ""));

  // clients at the gym (README 6.45): their own chats, below the online ones
  const gym = (await getSwitches()).onsite ? await gymChatList(trainer.id, "trainer") : [];

  return (
    <>
      <PageHeader title="แชท" />
      {gym.length > 0 && (
        <Panel className="mb-4">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">ลูกค้าที่ยิม</p>
          <ChatList meId={trainer.id} rows={gym.map((g) => ({ href: `/trainer/chat/gym/${g.otherId}`, name: g.name, gym: true, last: g.last, unread: g.unread }))} />
        </Panel>
      )}
      {rows.length === 0 ? gym.length ? null : (
        <EmptyState title="ยังไม่มีลูกค้า" body="เมื่อลูกค้าสมัครด้วยรหัสเชิญ ห้องแชทจะสร้างให้อัตโนมัติ" />
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {rows.map((t) => (
              <li key={t.id}>
                <Link href={`/trainer/chat/${t.client_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <Avatar name={t.client?.full_name ?? ""} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`truncate ${t.unread ? "font-semibold" : "font-medium"}`}>{t.client?.full_name}</span>
                      {t.last && <span className="num shrink-0 text-xs text-muted">{formatDateTime(t.last.created_at)}</span>}
                    </span>
                    <span className={`block truncate text-sm ${t.unread ? "text-ink" : "text-muted"}`}>
                      {t.last ? (t.last.sender_id === trainer.id ? "คุณ: " : "") + (t.last.body ?? "ส่งรูป") : "ยังไม่มีข้อความ"}
                    </span>
                  </span>
                  {t.unread > 0 && (
                    <span className="num min-w-5 rounded-full bg-red px-1.5 text-center text-xs leading-5 font-semibold text-on-accent">
                      {t.unread}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
