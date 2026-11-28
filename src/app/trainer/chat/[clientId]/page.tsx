import Link from "next/link";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadThread } from "@/lib/chat-data";
import { ChatWindow } from "@/components/chat/chat-window";
import { ChatScreen } from "@/components/chat/chat-screen";

export default async function TrainerChatThread({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const { trainer, client, relationship } = await requireMyClient(clientId);
  const supabase = await createClient();
  const { messages, imageUrls } = await loadThread(supabase, relationship.id);

  return (
    <ChatScreen
      backHref="/trainer/chat"
      name={client.full_name}
      sub="ลูกค้า"
      action={<Link href={`/trainer/clients/${clientId}`} className="px-2 text-sm font-medium text-brand-ink">โปรไฟล์</Link>}
    >
      <ChatWindow
        fill
        relationshipId={relationship.id}
        meId={trainer.id}
        otherName={client.full_name}
        viewer={{ role: "trainer", clientId }}
        initialMessages={messages}
        initialImageUrls={imageUrls}
      />
    </ChatScreen>
  );
}
