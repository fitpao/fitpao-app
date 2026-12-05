import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireMyClient } from "@/lib/auth";
import { addDays, startOfWeek, todayISO } from "@/lib/dates";
import { PageHeader } from "@/components/ui/misc";
import { ProgramBuilder } from "@/components/trainer/program-builder";
import { exerciseLibrary } from "@/lib/exercises-data";
import { createClient } from "@/lib/supabase/server";
import { canCoachOnline } from "@/lib/coach-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { NotPaidYet } from "@/components/trainer/not-paid";
import { programDraft } from "@/lib/intake-drafts";
import { AutoDraftNotes } from "@/components/intake/auto-notes";

export const metadata = { title: "สร้างโปรแกรมฝึก" };

export default async function NewProgramPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ auto?: string }> }) {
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
  // ค่าเริ่มต้น: วันจันทร์ถัดไป
  const nextMonday = addDays(startOfWeek(todayISO()), 7);
  const gen = auto ? await programDraft(supabase, clientId, nextMonday) : null;

  return (
    <>
      <Link href={`/trainer/clients/${clientId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} /> {client.full_name}
      </Link>
      <PageHeader title="สร้างโปรแกรมฝึก" description="เลือกรอบรายวัน รายสัปดาห์ หรือรายเดือน แล้วกำหนดท่าของแต่ละวัน" />
      {auto && <AutoDraftNotes notes={gen?.notes ?? null} missing={!gen} />}
      <ProgramBuilder clientId={clientId} clientName={client.full_name} defaultStart={nextMonday} initial={gen?.draft} library={await exerciseLibrary()} />
    </>
  );
}
