import Link from "next/link";
import { IdCard } from "lucide-react";
import { getMyCoach } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadThread } from "@/lib/chat-data";
import { ChatWindow } from "@/components/chat/chat-window";
import { ChatScreen } from "@/components/chat/chat-screen";
import { EmptyState } from "@/components/ui/misc";
import type { Profile } from "@/types/db";

/** the client's chat with their online coach (on /client/chat, or /client/chat/coach when there are gym chats too) */
export async function ClientCoachChat({ profile, backHref }: { profile: Profile; backHref: string }) {
  const coach = await getMyCoach(profile.id);
  if (!coach) return <EmptyState title="ยังไม่ได้เชื่อมกับเทรนเนอร์" body="กรอกรหัสเชิญที่หน้าแรกก่อน แล้วจะแชทกับโค้ชได้" />;
  const supabase = await createClient();
  const { messages, imageUrls } = await loadThread(supabase, coach.id);
  return (
    <ChatScreen backHref={backHref} name={coach.trainer.full_name} sub="โค้ชของคุณ" action={
      <Link href={`/coach/${coach.trainer_id}`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium hover:bg-surface-2"><IdCard size={16} aria-hidden /> โปรไฟล์โค้ช</Link>
    }>
      <ChatWindow fill relationshipId={coach.id} meId={profile.id} otherName={coach.trainer.full_name} viewer={{ role: "client" }} initialMessages={messages} initialImageUrls={imageUrls} />
    </ChatScreen>
  );
}
