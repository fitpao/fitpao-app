import Link from "next/link";
import { redirect } from "next/navigation";
import { IdCard } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadThread } from "@/lib/chat-data";
import { ChatWindow } from "@/components/chat/chat-window";
import { ChatScreen } from "@/components/chat/chat-screen";
import { EmptyState } from "@/components/ui/misc";

export const metadata = { title: "แชทกับเทรนเนอร์ที่ยิม" };

/** the client's chat with a trainer at the gym (README 6.45); the thread is made the first time it is opened */
export default async function ClientGymChat({ params }: { params: Promise<{ trainerId: string }> }) {
  const profile = await requireRole("client");
  const { trainerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(trainerId)) redirect("/client/chat");
  const coach = await getMyCoach(profile.id);
  if (coach?.trainer_id === trainerId) redirect("/client/chat/coach"); // the same person coaches online: one chat
  const supabase = await createClient();
  const { data: threadId, error } = await supabase.rpc("open_gym_thread", { p_other: trainerId });
  if (error || !threadId) return <EmptyState title="แชทกับเทรนเนอร์คนนี้ไม่ได้" body="แชทได้กับเทรนเนอร์ที่คุณมีแพ็กเทรนที่ยิม จนถึง 30 วันหลังแพ็กหมด" />;
  const [{ data: t }, { messages, imageUrls }] = await Promise.all([
    createAdminClient().from("profiles").select("full_name").eq("id", trainerId).maybeSingle(),
    loadThread(supabase, threadId as string, "gym_messages"),
  ]);
  const name = (t?.full_name as string) ?? "เทรนเนอร์";
  return (
    <ChatScreen backHref="/client/chat" name={name} sub="เทรนเนอร์ที่ยิม" action={
      <Link href={`/client/find/${trainerId}`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium hover:bg-surface-2"><IdCard size={16} aria-hidden /> โปรไฟล์</Link>
    }>
      <ChatWindow fill table="gym_messages" relationshipId={threadId as string} meId={profile.id} otherName={name} initialMessages={messages} initialImageUrls={imageUrls} />
    </ChatScreen>
  );
}
