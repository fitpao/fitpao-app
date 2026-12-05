import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireMyClient } from "@/lib/auth";
import { addDays, startOfWeek, todayISO } from "@/lib/dates";
import { PageHeader } from "@/components/ui/misc";
import { MealPlanBuilder } from "@/components/trainer/meal-plan-builder";
import { createClient } from "@/lib/supabase/server";
import { canCoachOnline } from "@/lib/coach-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { NotPaidYet } from "@/components/trainer/not-paid";
import { EmptyState } from "@/components/ui/misc";
import { mealPlanDraft } from "@/lib/intake-drafts";
import { AutoDraftNotes } from "@/components/intake/auto-notes";

export const metadata = { title: "สร้างแผนอาหาร" };

export default async function NewMealPlanPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ auto?: string }> }) {
  const { clientId } = await params;
  const { auto } = await searchParams;
  const { client } = await requireMyClient(clientId);
  // online coaching starts after the client buys a package (the database refuses it otherwise)
  const supabase = await createClient();
  const paid = await canCoachOnline(supabase, clientId);
  if (!paid) {
    const { count: before } = await createAdminClient().from("subscriptions").select("id", { count: "exact", head: true }).eq("client_id", clientId).in("status", ["active", "expired"]);
    return (
      <>
        <Link href={`/trainer/clients/${clientId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft size={16} /> {client.full_name}
        </Link>
        <NotPaidYet clientId={clientId} name={client.full_name} expired={(before ?? 0) > 0} />
      </>
    );
  }
  // one planner at a time (README 6.43): the client may have picked the trainer at the gym
  const { data: canPlan } = await supabase.rpc("can_plan_meals", { p_client: clientId });
  if (!canPlan) {
    return (
      <>
        <Link href={`/trainer/clients/${clientId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft size={16} /> {client.full_name}
        </Link>
        <EmptyState title="คุณไม่ได้เป็นผู้วางแผนอาหารของลูกค้าคนนี้" body="ลูกค้าเลือกให้เทรนเนอร์ที่ยิมวางแผนอาหารและอาหารเสริม คุณดูแผนได้ในหน้าลูกค้า ถ้าลูกค้าอยากให้คุณวาง ลูกค้าส่งคำขอมา แล้วคุณกดรับ" />
      </>
    );
  }
  const start = addDays(startOfWeek(todayISO()), 7);
  const gen = auto ? await mealPlanDraft(supabase, clientId, start) : null;

  return (
    <>
      <Link href={`/trainer/clients/${clientId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} /> {client.full_name}
      </Link>
      <PageHeader title="สร้างแผนอาหาร" description="กำหนดเป้า Macros ต่อวัน แล้วใส่เมนูของแต่ละมื้อ" />
      {auto && <AutoDraftNotes notes={gen?.notes ?? null} missing={!gen} />}
      <MealPlanBuilder clientId={clientId} defaultStart={start} initial={gen?.draft} />
    </>
  );
}
