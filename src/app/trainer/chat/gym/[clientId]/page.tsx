import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadThread } from "@/lib/chat-data";
import { ChatWindow } from "@/components/chat/chat-window";
import { ChatScreen } from "@/components/chat/chat-screen";
import { EmptyState } from "@/components/ui/misc";

export const metadata = { title: "แชทลูกค้าที่ยิม" };

/** the trainer's chat with a client at the gym (README 6.45) */
export default async function TrainerGymChat({ params }: { params: Promise<{ clientId: string }> }) {
  const me = await requireRole("trainer");
  const { clientId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) redirect("/trainer/chat");
  const admin = createAdminClient();
  const { data: rel } = await admin.from("coaching_relationships").select("id").eq("trainer_id", me.id).eq("client_id", clientId).eq("status", "active").maybeSingle();
  if (rel) redirect(`/trainer/chat/${clientId}`); // also an online client: one chat
  const supabase = await createClient();
  const { data: threadId, error } = await supabase.rpc("open_gym_thread", { p_other: clientId });
  if (error || !threadId) return <EmptyState title="แชทกับลูกค้าคนนี้ไม่ได้" body="แชทได้กับลูกค้าที่มีแพ็กเทรนกับคุณที่ยิม จนถึง 30 วันหลังแพ็กหมด" />;
  const [{ data: c }, { messages, imageUrls }] = await Promise.all([
    admin.from("profiles").select("full_name").eq("id", clientId).maybeSingle(),
    loadThread(supabase, threadId as string, "gym_messages"),
  ]);
  const name = (c?.full_name as string) ?? "ลูกค้า";
  return (
    <ChatScreen backHref="/trainer/chat" name={name} sub="ลูกค้าที่ยิม" action={<Link href={`/trainer/onsite/clients/${clientId}`} className="px-2 text-sm font-medium text-brand-ink">ข้อมูลลูกค้า</Link>}>
      <ChatWindow fill table="gym_messages" relationshipId={threadId as string} meId={me.id} otherName={name} initialMessages={messages} initialImageUrls={imageUrls} />
    </ChatScreen>
  );
}
