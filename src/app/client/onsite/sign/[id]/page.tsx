import { requireRole } from "@/lib/auth";
import { SessionSign } from "@/components/sign/session-sign";

export const metadata = { title: "ลงชื่อรับการเทรน" };

export default async function ClientSignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("client");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <SessionSign me={me} sessionId={id} error={sp.error} />;
}
