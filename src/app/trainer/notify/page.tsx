import { requireRole } from "@/lib/auth";
import { NotifySettings } from "@/components/notify/notify-settings";

export const metadata = { title: "การแจ้งเตือน" };

export default async function TrainerNotify({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; code?: string }> }) {
  const me = await requireRole("trainer");
  return <NotifySettings userId={me.id} sp={await searchParams} />;
}
