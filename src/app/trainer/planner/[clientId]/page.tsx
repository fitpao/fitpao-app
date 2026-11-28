import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// a notice about who plans a client's meals (README 6.43) opens the right page: the online client page, or the
// client's page at the gym
export default async function PlannerLink({ params }: { params: Promise<{ clientId: string }> }) {
  const me = await requireRole("trainer");
  const { clientId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("coaching_relationships").select("id").eq("client_id", clientId).eq("trainer_id", me.id).eq("status", "active").limit(1);
  redirect(data?.length ? `/trainer/clients/${clientId}#meals` : `/trainer/onsite/clients/${clientId}#meals`);
}
