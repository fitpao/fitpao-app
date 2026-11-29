import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { reportPeriod, reportTitle } from "@/components/retention/report-view";
import { Badge, EmptyState, PageHeader } from "@/components/ui/misc";
import type { ProgressReport } from "@/types/db";

export const metadata = { title: "สรุปรายเดือน" };

export default async function ReportsPage() {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase
    .from("progress_reports")
    .select("id, month_no, period_start, period_end, read_at")
    .eq("client_id", profile.id)
    .order("created_at", { ascending: false });
  const list = (data ?? []) as Pick<ProgressReport, "id" | "month_no" | "period_start" | "period_end" | "read_at">[];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สรุปความคืบหน้ารายเดือน" />
      {list.length === 0 ? (
        <EmptyState title="ยังไม่มีสรุปจากโค้ช" body="โค้ชจะส่งสรุปให้ทุกเดือน ทั้งผลการฝึก ร่างกาย และเป้าหมายเดือนถัดไป" />
      ) : (
        <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)]">
          {list.map((r) => (
            <li key={r.id}>
              <Link href={`/client/reports/${r.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"><FileText size={20} aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{reportTitle(r)}</span>
                  <span className="num block truncate text-sm text-muted">{reportPeriod(r)}</span>
                </span>
                {!r.read_at && <Badge tone="blue">ใหม่</Badge>}
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
