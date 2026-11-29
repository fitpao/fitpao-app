import { CheckCheck } from "lucide-react";
import { notFound } from "next/navigation";
import { athleteEnabled } from "@/lib/switches";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, todayISO } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { loadAthlete } from "@/lib/athlete-data";
import { BP_CAT, bpCat, bpRecent } from "@/lib/athlete";
import { resolveMedNote } from "@/actions/athlete";
import { ClientHeader } from "@/components/trainer/client-header";
import { MedNoteForm } from "@/components/athlete/forms";
import { AlertList, BpChart, LabTable, MedSummary, MedThread } from "@/components/athlete/views";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "สุขภาพนักกีฬา" };

export default async function TrainerAthletePage({ params }: { params: Promise<{ clientId: string }> }) {
  if (!(await athleteEnabled())) notFound();
  const { clientId } = await params;
  const { trainer, client } = await requireMyClient(clientId);
  const supabase = await createClient();
  const today = todayISO();
  const [member, a] = await Promise.all([getMembership(supabase, clientId), loadAthlete(supabase, clientId, today)]);
  const athlete = member.current?.package.tier === "athlete";
  const bp = bpRecent(a.bps, today);
  const names = { [trainer.id]: "คุณ (โค้ช)", [clientId]: client.full_name };

  return (
    <div className="flex flex-col gap-5">
      <ClientHeader clientId={clientId} name={client.full_name} athlete={athlete || a.labs.length + a.bps.length + a.meds.length > 0} />
      <p className="rounded-[16px] bg-surface-2 px-4 py-3 text-sm text-muted">
        ลูกค้าบันทึกข้อมูลหน้านี้เอง โค้ชอ่านและคอมเมนต์ได้ แต่แก้ไม่ได้ แอปไม่แนะนำยาหรือขนาดยา ถ้าค่าผิดปกติให้แนะนำลูกค้าปรึกษาแพทย์ผู้ดูแล
        {!athlete && " · ตอนนี้ลูกค้าไม่ได้อยู่ในแพ็กเกจนักกีฬา จึงบันทึกเพิ่มไม่ได้"}
      </p>

      <AlertList alerts={a.alerts} />

      <Panel>
        <PanelHeader title="ผลเลือด 4 ครั้งล่าสุด" />
        <LabTable labs={a.labs} sex={a.sex} fileUrls={a.fileUrls} />
      </Panel>

      <Panel>
        <PanelHeader
          title="ความดันโลหิต 90 วัน"
          action={bp && <Badge tone={BP_CAT[bp.cat].tone}><span className="num">{bp.averaged ? "เฉลี่ย 7 วัน " : ""}{bp.sys}/{bp.dia}</span> · {BP_CAT[bp.cat].label}</Badge>}
        />
        <div className="p-4"><BpChart bps={a.bps} /></div>
        {a.bps.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {[...a.bps].reverse().slice(0, 5).map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                <span className="flex-1 text-muted">{formatDateTime(b.measured_at)}</span>
                <span className="num font-medium">{b.sys}/{b.dia}{b.pulse ? ` · ${b.pulse} bpm` : ""}</span>
                <span className="w-28 text-right text-xs text-muted">{BP_CAT[bpCat(b.sys, b.dia)].label}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ยาและฮอร์โมนที่ลูกค้าบันทึก" action={a.openAsks > 0 && <Badge tone="yellow">รอลูกค้าตรวจสอบ {a.openAsks}</Badge>} />
        {a.meds.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ลูกค้ายังไม่ได้บันทึก</p>
        ) : (
          <ul className="divide-y divide-line">
            {a.meds.map((m) => {
              const thread = a.notes.filter((n) => n.med_id === m.id);
              const open = thread.filter((n) => n.ask && !n.resolved_at);
              return (
                <li key={m.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-start gap-2">
                    <MedSummary m={m} />
                    {open.length > 0 && <Badge tone="yellow">รอลูกค้าตรวจสอบ</Badge>}
                  </div>
                  <MedThread notes={thread} meId={trainer.id} names={names} />
                  {open.map((n) => (
                    <form key={n.id} action={resolveMedNote}>
                      <input type="hidden" name="id" value={n.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <button type="submit" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><CheckCheck size={16} aria-hidden /> ปิดคำขอ (คุยกันแล้ว)</button>
                    </form>
                  ))}
                  <MedNoteForm medId={m.id} coachView asked={open.length > 0} />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
