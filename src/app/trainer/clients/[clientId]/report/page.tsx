import { Send } from "lucide-react";
import { ClientHeader } from "@/components/trainer/client-header";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, todayISO, toLocalISODate } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { buildReportStats, loadReportInputs, monthNo, reportDraft, reportDueIn, reportWindow } from "@/lib/report";
import { nudgeRenewal } from "@/actions/reports";
import { ReportComposer } from "@/components/trainer/report-composer";
import { ReportView, reportPeriod, reportTitle } from "@/components/retention/report-view";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { ProgressReport } from "@/types/db";

export const metadata = { title: "สรุปรายเดือน" };

export default async function ClientReportPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const { trainer, client, relationship } = await requireMyClient(clientId);
  const supabase = await createClient();
  const today = todayISO();
  const { from, to } = reportWindow(today);

  const [inputs, member, reportsRes] = await Promise.all([
    loadReportInputs(supabase, clientId, from, to),
    getMembership(supabase, clientId),
    supabase.from("progress_reports").select("*").eq("client_id", clientId).order("created_at", { ascending: false }).limit(24),
  ]);
  const stats = buildReportStats(inputs, from, to);
  const reports = (reportsRes.data ?? []) as ProgressReport[];
  const last = reports[0] ?? null;
  const dueIn = reportDueIn(last?.created_at ?? null, relationship.started_at, today);
  const firstName = client.full_name.split(" ")[0] ?? "";
  const canRenew = member.renewDue || member.expired;
  const nudgedToday = !!member.nudgedAt && Date.now() - new Date(member.nudgedAt).getTime() < 20 * 3600_000;

  return (
    <div className="flex flex-col gap-5">
      <ClientHeader clientId={clientId} name={client.full_name} athlete={member.current?.package.tier === "athlete"} />
      <PageHeader
        title={`สรุปเดือนที่ ${monthNo(relationship.started_at, to)}`}
        description={`${formatThaiDate(from, "short")} – ${formatThaiDate(to, "short")} · ตัวเลขจากที่ลูกค้าบันทึก 30 วันล่าสุด`}
        action={dueIn <= 0 ? <Badge tone="blue">ถึงรอบส่งแล้ว</Badge> : <Badge tone="neutral">รอบถัดไปอีก {dueIn} วัน</Badge>}
      />

      <Panel className="flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-[13rem] flex-1">
          <p className="font-medium">
            {member.current ? `${member.current.package.name} · หมด ${formatThaiDate(toLocalISODate(member.until!), "short")}` : member.expired ? "แพ็กเกจหมดแล้ว" : "ยังไม่ได้ซื้อแพ็กเกจ"}{" "}
            {member.current && <span className={`num font-normal ${member.renewDue ? "text-red" : "text-muted"}`}>(เหลือ {member.daysLeft} วัน)</span>}
          </p>
          <p className="text-sm text-muted">
            {member.next
              ? `ต่ออายุแล้ว: ${member.next.package.name} เริ่ม ${formatThaiDate(toLocalISODate(member.next.current_period_start!), "short")}`
              : member.nudgedAt
                ? `ชวนต่ออายุไปแล้ว ${formatThaiDate(toLocalISODate(member.nudgedAt), "short")}`
                : canRenew
                  ? "ลูกค้าเห็นการแจ้งเตือนต่ออายุแล้ว ส่งสรุปพร้อมชวนต่อจะได้ผลที่สุด"
                  : "ลูกค้าจะเห็นการแจ้งเตือนต่ออายุเมื่อเหลือ 14 วัน"}
          </p>
        </div>
        {canRenew && (
          <form action={nudgeRenewal}>
            <input type="hidden" name="client_id" value={clientId} />
            <SubmitButton variant="secondary" size="sm" disabled={nudgedToday}>
              <Send size={14} /> {nudgedToday ? "ชวนต่ออายุแล้ววันนี้" : "ส่งข้อความชวนต่ออายุ"}
            </SubmitButton>
          </form>
        )}
      </Panel>

      <ReportComposer
        key={last?.id ?? "first"}
        clientId={clientId}
        coachName={trainer.full_name}
        base={{ stats, period_start: from, period_end: to, month_no: monthNo(relationship.started_at, to) }}
        draft={reportDraft(firstName, stats)}
        renewLabel={canRenew ? (member.expired ? "แพ็กเกจหมดแล้ว" : `เหลือ ${member.daysLeft} วัน`) : null}
      />

      <Panel>
        <PanelHeader title="สรุปที่ส่งแล้ว" />
        {reports.length === 0 ? (
          <p className="p-4 text-sm text-muted">ยังไม่เคยส่งสรุปให้ลูกค้ารายนี้</p>
        ) : (
          <ul className="divide-y divide-line">
            {reports.map((r) => (
              <li key={r.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{reportTitle(r)}</span>
                      <span className="num block truncate text-sm text-muted">ส่ง {formatThaiDate(toLocalISODate(r.created_at), "short")} · {reportPeriod(r)}</span>
                    </span>
                    {r.read_at ? <Badge tone="green">อ่านแล้ว</Badge> : <Badge tone="neutral">ยังไม่อ่าน</Badge>}
                  </summary>
                  <div className="border-t border-line bg-bg p-4"><ReportView r={r} coachName={trainer.full_name} /></div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
