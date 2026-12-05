import { requireRole } from "@/lib/auth";
import { SessionSign } from "@/components/sign/session-sign";

export const metadata = { title: "ให้ลูกค้าลงชื่อ" };

export default async function TrainerSignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("trainer");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <SessionSign me={me} sessionId={id} error={sp.error} />;
}
