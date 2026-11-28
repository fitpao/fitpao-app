import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { gymChatList } from "@/lib/gym-chat-data";
import { getSwitches } from "@/lib/switches";
import { ClientCoachChat } from "@/components/chat/client-coach-chat";
import { ChatList, type ChatListRow } from "@/components/chat/chat-list";
import { EmptyState, PageHeader, Panel } from "@/components/ui/misc";
import type { Message } from "@/types/db";

export const metadata = { title: "แชท" };

/**
 * แชท: straight into the online coach's chat when that's the only one; with trainers at the gym too (README 6.45),
 * a list of everyone the client trains with.
 */
export default async function ClientChatPage() {
  const profile = await requireRole("client");
  const [coach, sw] = await Promise.all([getMyCoach(profile.id), getSwitches()]);
  const gym = sw.onsite ? await gymChatList(profile.id, "client") : [];
  if (!gym.length) return <ClientCoachChat profile={profile} backHref="/client" />;
  const rows: ChatListRow[] = [];
  if (coach) {
    const supabase = await createClient();
    const { data } = await supabase.from("messages").select("*").eq("relationship_id", coach.id).order("created_at", { ascending: false }).limit(50);
    const m = (data ?? []) as Message[];
    rows.push({ href: "/client/chat/coach", name: coach.trainer.full_name, gym: false, last: m[0] ?? null, unread: m.filter((x) => x.sender_id !== profile.id && !x.read_at).length });
  }
  for (const g of gym) rows.push({ href: `/client/chat/gym/${g.otherId}`, name: g.name, gym: true, last: g.last, unread: g.unread });
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="แชท" description="คุยกับโค้ชและเทรนเนอร์ของคุณ · จ่ายเงินในแอปเท่านั้นถึงได้รับความคุ้มครอง" />
      {rows.length ? <Panel><ChatList rows={rows} meId={profile.id} /></Panel> : <EmptyState title="ยังไม่มีแชท" />}
    </div>
  );
}
