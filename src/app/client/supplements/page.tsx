import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { loadSupps } from "@/lib/supps-data";
import { SUPP_DAYS, TIMING } from "@/lib/supps";
import { SuppChecklist } from "@/components/supps/supp-checklist";
import { AdminNotice } from "@/components/admin/notice";
import { PlannerCard } from "@/components/care/meal-planner";
import { loadPlannerState } from "@/lib/meal-planner";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "อาหารเสริม" };

export default async function ClientSupplementsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await requireRole("client");
  const supabase = await createClient();
  const today = todayISO();
  const data = await loadSupps(supabase, me.id, today);
  const rows = data.withAdherence(true).filter((s) => s.active);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="อาหารเสริม" description={`ตามที่เทรนเนอร์แนะนำ (ออนไลน์หรือที่ยิม) · ${formatThaiDate(today, "long")}`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <PlannerCard s={await loadPlannerState(supabase, me.id)} back="/client/supplements" />
      {rows.length === 0 ? (
        <EmptyState title="ยังไม่มีอาหารเสริม" body="เมื่อเทรนเนอร์แนะนำ รายการจะขึ้นที่นี่และที่หน้าแรกเป็นเช็กลิสต์ประจำวัน" />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:items-start">
          <Panel>
            <PanelHeader title="วันนี้" />
            <SuppChecklist items={data.todayItems} date={today} />
          </Panel>
          <Panel>
            <PanelHeader title="ทั้งหมด" action={<span className="text-sm text-muted">7 วันล่าสุด</span>} />
            <ul className="divide-y divide-line">
              {rows.map((s) => (
                <li key={s.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-sm text-muted">{s.dose} · {TIMING[s.timing]} · {SUPP_DAYS[s.days]}</p>
                    {s.note && <p className="mt-1 text-sm">{s.note}</p>}
                  </div>
                  {s.week.due > 0 && (
                    <Badge tone={s.week.taken / s.week.due >= 0.8 ? "green" : "neutral"}>
                      <span className="num">{s.week.taken}/{s.week.due}</span>
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
      <p className="text-xs text-muted">อาหารเสริมเป็นตัวช่วย ไม่ใช่สิ่งจำเป็น ถ้ามีโรคประจำตัว ตั้งครรภ์ หรือทานยาอยู่ ให้ปรึกษาแพทย์ก่อน</p>
    </div>
  );
}
