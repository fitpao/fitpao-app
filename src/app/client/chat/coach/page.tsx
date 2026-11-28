import { requireRole } from "@/lib/auth";
import { ClientCoachChat } from "@/components/chat/client-coach-chat";

export const metadata = { title: "แชทกับโค้ช" };

export default async function ClientCoachChatPage() {
  const profile = await requireRole("client");
  return <ClientCoachChat profile={profile} backHref="/client/chat" />;
}
