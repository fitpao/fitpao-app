import { notFound } from "next/navigation";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/subscription";
import { ReportView } from "@/components/retention/report-view";
import { RenewCard } from "@/components/retention/renew-card";
import { MarkRead } from "@/components/retention/mark-read";
import type { ProgressReport } from "@/types/db";

export const metadata = { title: "สรุปความคืบหน้า" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole("client");
  const { id } = await params;
  const supabase = await createClient();
  // RLS: only the client's own reports come back
  const { data } = await supabase.from("progress_reports").select("*").eq("id", id).eq("client_id", profile.id).maybeSingle();
  if (!data) notFound();
  const r = data as ProgressReport;
  const [coach, member] = await Promise.all([getMyCoach(profile.id), r.renew_invite ? getMembership(supabase, profile.id) : null]);
  return (
    <div className="flex flex-col gap-5">
      {!r.read_at && <MarkRead reportId={r.id} />}
      <ReportView r={r} coachName={coach?.trainer.full_name} footer={member ? <RenewCard clientId={profile.id} member={member} /> : null} />
    </div>
  );
}
