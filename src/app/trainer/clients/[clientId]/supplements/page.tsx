import { Pause, Play, Trash2 } from "lucide-react";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { loadHealthContext, loadSupps } from "@/lib/supps-data";
import { SUPP_DAYS, TIMING } from "@/lib/supps";
import { deleteSupplement, setSupplementActive } from "@/actions/supplements";
import { ClientHeader } from "@/components/trainer/client-header";
import { SuppAddForm } from "@/components/supps/supp-manager";
import { athleteEnabled } from "@/lib/switches";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { AdminNotice } from "@/components/admin/notice";
import { PlannerBox } from "@/components/care/meal-planner";
import { loadPlannerState } from "@/lib/meal-planner";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "อาหารเสริมของลูกค้า" };

export default async function TrainerSupplementsPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ clientId }, sp] = await Promise.all([params, searchParams]);
  const { client, trainer } = await requireMyClient(clientId);
  const supabase = await createClient();
  const today = todayISO();
  const [member, data, health, athleteOn, { data: canPlan }, planner] = await Promise.all([getMembership(supabase, clientId), loadSupps(supabase, clientId, today), loadHealthContext(supabase, clientId), athleteEnabled(), supabase.rpc("can_plan_meals", { p_client: clientId }), loadPlannerState(supabase, clientId)]);
  const rows = data.withAdherence(false);
  const active = rows.filter((s) => s.active);
  const stopped = rows.filter((s) => !s.active);
  const tot = active.reduce((a, s) => ({ due: a.due + s.week.due, taken: a.taken + s.week.taken }), { due: 0, taken: 0 });

  return (
    <div className="flex flex-col gap-5">
      <ClientHeader clientId={clientId} name={client.full_name} athlete={member.current?.package.tier === "athlete"} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {/* one planner for meals and supplements (README 6.43); the other side reads */}
      <PlannerBox s={planner} me={trainer.id} clientName={client.full_name} back={`/trainer/clients/${clientId}/supplements`} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <Panel>
          <PanelHeader
            title="อาหารเสริมที่แนะนำ"
            action={tot.due > 0 && <span className="num text-sm text-muted">7 วันที่ผ่านมา ทาน {tot.taken}/{tot.due}</span>}
          />
          {active.length === 0 ? (
            <p className="p-4 text-[15px] text-muted">ยังไม่มีรายการ เพิ่มจากฟอร์มด้านข้าง ลูกค้าจะเห็นเป็นเช็กลิสต์ที่หน้าแรก</p>
          ) : (
            <ul className="divide-y divide-line">
              {active.map((s) => {
                const pct = s.week.due ? Math.round((s.week.taken / s.week.due) * 100) : null;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{s.name} <span className="font-normal text-muted">{s.dose}</span></p>
                      <p className="text-sm text-muted">{TIMING[s.timing]} · {SUPP_DAYS[s.days]} · เริ่ม {formatThaiDate(s.since)}{s.note ? ` · ${s.note}` : ""}</p>
                    </div>
                    {pct == null ? (
                      <Badge>ยังไม่ถึงวันทาน</Badge>
                    ) : (
                      <Badge tone={pct >= 80 ? "green" : pct >= 50 ? "yellow" : "red"}>
                        <span className="num">ทาน {s.week.taken}/{s.week.due}</span>
                      </Badge>
                    )}
                    {canPlan && <form action={setSupplementActive}>
                      <input type="hidden" name="supplement_id" value={s.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <input type="hidden" name="active" value="false" />
                      <button type="submit" className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink">
                        <Pause size={14} aria-hidden /> หยุด
                      </button>
                    </form>}
                  </li>
                );
              })}
            </ul>
          )}
          {stopped.length > 0 && (
            <>
              <h3 className="border-t border-line px-4 pt-3 text-sm font-semibold text-muted">หยุดแล้ว</h3>
              <ul className="divide-y divide-line">
                {stopped.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-muted">
                    <span className="min-w-0 flex-1 truncate">{s.name} · {s.dose}{s.stopped_on ? ` · หยุด ${formatThaiDate(s.stopped_on)}` : ""}</span>
                    {canPlan && <><form action={setSupplementActive}>
                      <input type="hidden" name="supplement_id" value={s.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <input type="hidden" name="active" value="true" />
                      <button type="submit" className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2 hover:text-ink">
                        <Play size={14} aria-hidden /> ใช้ต่อ
                      </button>
                    </form>
                    <form action={deleteSupplement}>
                      <input type="hidden" name="supplement_id" value={s.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <ConfirmButton message={`ลบ ${s.name}? ถ้าลูกค้าเคยติ๊กไว้ ระบบจะเก็บประวัติไว้แทนการลบ`} className="rounded-md p-2 hover:bg-red-soft hover:text-red">
                        <Trash2 size={16} aria-label={`ลบ ${s.name}`} />
                      </ConfirmButton>
                    </form></>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        {canPlan ? <Panel>
          <PanelHeader title="เพิ่มอาหารเสริม" />
          <SuppAddForm clientId={clientId} health={health} athleteOn={athleteOn} />
          <p className="border-t border-line px-4 py-3 text-xs text-muted">
            เฉพาะอาหารเสริมทั่วไปที่ซื้อได้เอง ยา ฮอร์โมน และสารควบคุมใส่ที่นี่ไม่ได้ ระบบตรวจทั้งในหน้านี้และในฐานข้อมูล
          </p>
        </Panel> : <p className="text-sm text-muted">ดูได้อย่างเดียว ผู้วางแผนอาหารเป็นคนเพิ่มหรือหยุดอาหารเสริม</p>}
      </div>
    </div>
  );
}
