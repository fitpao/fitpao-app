import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, startOfWeek, todayISO } from "@/lib/dates";
import { mealPlanDraft } from "@/lib/intake-drafts";
import { PageHeader } from "@/components/ui/misc";
import { MealPlanBuilder } from "@/components/trainer/meal-plan-builder";
import { AutoDraftNotes } from "@/components/intake/auto-notes";

export const metadata = { title: "สร้างแผนอาหาร" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** a trainer at the gym writes the meal plan of a client with no online package running (README 6.26) */
export default async function OnsiteMealPlanPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ auto?: string }> }) {
  await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const [{ clientId }, { auto }] = await Promise.all([params, searchParams]);
  if (!UUID.test(clientId)) notFound();
  const supabase = await createClient();
  const { data: can } = await supabase.rpc("can_plan_meals", { p_client: clientId });
  if (!can) notFound();
  const admin = createAdminClient();
  const { data: client } = await admin.from("profiles").select("full_name").eq("id", clientId).maybeSingle();
  const start = addDays(startOfWeek(todayISO()), 7);
  // the draft reads the client's assessment with the server key, after the check above (gym trainers don't read it under RLS)
  const gen = auto ? await mealPlanDraft(admin, clientId, start) : null;
  const back = `/trainer/onsite/clients/${clientId}`;

  return (
    <>
      <Link href={back} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} /> {client?.full_name ?? "ลูกค้า"}
      </Link>
      <PageHeader title="สร้างแผนอาหาร" description="กำหนดเป้า Macros ต่อวัน แล้วใส่เมนูของแต่ละมื้อ ลูกค้าเห็นในเมนูอาหารและส่งรูปที่กินให้คุณดู" />
      {auto && <AutoDraftNotes notes={gen?.notes ?? null} missing={!gen} />}
      <MealPlanBuilder clientId={clientId} defaultStart={start} initial={gen?.draft} onsite />
    </>
  );
}
