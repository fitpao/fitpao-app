import { Crown, Trash2 } from "lucide-react";
import { notFound } from "next/navigation";
import { athleteEnabled } from "@/lib/switches";
import { getMyCoach, requireRole } from "@/lib/auth";
import { packagesForClient } from "@/lib/coach-prices-data";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatThaiDate, todayISO } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { loadAthlete } from "@/lib/athlete-data";
import { BP_CAT, bpCat, bpRecent } from "@/lib/athlete";
import { deleteBp, deleteLab, deleteMed } from "@/actions/athlete";
import { BpForm, LabForm, MedEditToggle, MedForm, MedNoteForm } from "@/components/athlete/forms";
import { AlertList, BpChart, LabTable, MedSummary, MedThread } from "@/components/athlete/views";
import { ButtonLink } from "@/components/ui/button";
import { UpgradeCard } from "@/components/retention/upgrade-card";
import { paidFor, upgradeOffer } from "@/lib/upgrade";
import type { Package } from "@/types/db";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "สุขภาพนักกีฬา" };

export default async function ClientAthletePage() {
  if (!(await athleteEnabled())) notFound();
  const me = await requireRole("client");
  const supabase = await createClient();
  const today = todayISO();
  const [member, coach, a] = await Promise.all([getMembership(supabase, me.id), getMyCoach(me.id), loadAthlete(supabase, me.id, today)]);
  const access = member.current?.package.tier === "athlete";
  const [{ data: pkgs }, { data: paid }] = access
    ? [{ data: [] }, { data: [] }]
    : await Promise.all([
        supabase.from("packages").select("*").eq("is_active", true),
        supabase.from("payments").select("subscription_id, status, amount_satang").eq("subscription_id", member.current?.id ?? "00000000-0000-0000-0000-000000000000"),
      ]);
  const offer = access ? null : upgradeOffer(member, await packagesForClient(me.id, (pkgs ?? []) as Package[]), Date.now(), paidFor(paid ?? [], member.current?.id));
  const hasData = a.labs.length + a.bps.length + a.meds.length > 0;

  if (!access && !hasData)
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="สุขภาพนักกีฬา" />
        {offer ? (
          <>
            <UpgradeCard offer={offer} renewalQueued={!!member.next} />
            <ButtonLink href="/client/billing" size="sm" variant="ghost" className="self-start">ดูแพ็กเกจทั้งหมด</ButtonLink>
          </>
        ) : (
          <Panel className="flex flex-col items-start gap-3 p-5">
            <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand-ink"><Crown size={22} aria-hidden /></span>
            <h2 className="text-lg font-semibold">สำหรับแพ็กเกจนักกีฬา</h2>
            <ul className="list-disc pl-5 text-[15px] text-muted">
              <li>บันทึกผลเลือด แล้วระบบเทียบกับช่วงปกติให้</li>
              <li>บันทึกความดันที่บ้าน ดูค่าเฉลี่ย 7 วัน</li>
              <li>บันทึกยาตามใบสั่งแพทย์ โค้ชเห็นและคอมเมนต์ได้</li>
              <li>แจ้งเตือนเมื่อค่าเกินเกณฑ์ที่ควรพบแพทย์</li>
            </ul>
            <ButtonLink href="/client/billing" size="sm">ดูแพ็กเกจนักกีฬา</ButtonLink>
          </Panel>
        )}
      </div>
    );

  const bp = bpRecent(a.bps, today);
  const names: Record<string, string> = { [me.id]: "คุณ", ...(coach ? { [coach.trainer_id]: `โค้ช ${coach.trainer.full_name}` } : {}) };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สุขภาพนักกีฬา" description="ผลเลือด ความดัน และยาที่แพทย์สั่ง โค้ชเห็นข้อมูลหน้านี้และคอมเมนต์ได้" />
      {!access && (
        <p className="rounded-[14px] bg-yellow-soft px-4 py-3 text-[15px]">
          แพ็กเกจนักกีฬาหมดแล้ว ดูประวัติได้ แต่บันทึกใหม่ไม่ได้ <a href="/client/billing" className="font-medium text-brand-ink underline underline-offset-4">ต่ออายุ</a>
        </p>
      )}
      {offer && <UpgradeCard offer={offer} renewalQueued={!!member.next} />}
      {a.openAsks > 0 && (
        <p role="status" className="rounded-[14px] border border-yellow bg-yellow-soft px-4 py-3 text-[15px] font-medium">
          โค้ชขอให้ตรวจสอบรายการยา {a.openAsks} รายการ ดูด้านล่างแล้วตอบโค้ชได้เลย
        </p>
      )}

      <section aria-label="สรุป" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">สิ่งที่ควรรู้</h2>
        <AlertList alerts={a.alerts} />
      </section>

      <Panel>
        <PanelHeader title="ผลเลือด" action={<span className="text-sm text-muted">ตรวจซ้ำทุก 8–12 สัปดาห์</span>} />
        <LabTable labs={a.labs} sex={a.sex} fileUrls={a.fileUrls} />
        {a.labs.length > 0 && (
          <details className="border-t border-line">
            <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted">แก้ไข / ลบผลที่บันทึกไว้</summary>
            <ul className="divide-y divide-line border-t border-line">
              {[...a.labs].reverse().map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <span className="flex-1">{formatThaiDate(l.test_date, "short")}{l.lab_name ? ` · ${l.lab_name}` : ""}</span>
                  <form action={deleteLab}>
                    <input type="hidden" name="id" value={l.id} />
                    <ConfirmButton message={`ลบผลเลือดวันที่ ${formatThaiDate(l.test_date, "short")}?`} className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red">
                      <Trash2 size={16} aria-label="ลบ" />
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          </details>
        )}
        {access && (
          <details className="border-t border-line" open={a.labs.length === 0}>
            <summary className="cursor-pointer px-4 py-3 font-medium text-brand-ink">+ บันทึกผลเลือด</summary>
            <LabForm userId={me.id} sex={a.sex} today={today} />
          </details>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <Panel>
          <PanelHeader
            title="ความดันโลหิต"
            action={bp && <Badge tone={BP_CAT[bp.cat].tone}><span className="num">{bp.averaged ? "เฉลี่ย 7 วัน " : ""}{bp.sys}/{bp.dia}</span> · {BP_CAT[bp.cat].label}</Badge>}
          />
          <div className="p-4"><BpChart bps={a.bps} /></div>
          {a.bps.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {[...a.bps].reverse().slice(0, 5).map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <span className="flex-1 text-muted">{formatDateTime(b.measured_at)}</span>
                  <span className="num font-medium">{b.sys}/{b.dia}</span>
                  <span className="w-28 text-right text-xs text-muted">{BP_CAT[bpCat(b.sys, b.dia)].label}</span>
                  <form action={deleteBp}>
                    <input type="hidden" name="id" value={b.id} />
                    <ConfirmButton message="ลบค่าความดันนี้?" className="rounded-md p-1.5 text-muted hover:bg-red-soft hover:text-red"><Trash2 size={14} aria-label="ลบ" /></ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {access && (
          <Panel>
            <PanelHeader title="บันทึกความดัน" />
            <BpForm />
          </Panel>
        )}
      </div>

      <Panel>
        <PanelHeader title="ยาและฮอร์โมนตามใบสั่งแพทย์" />
        <p className="border-b border-line bg-surface-2 px-4 py-2.5 text-sm text-muted">
          บันทึกตามที่แพทย์สั่งเท่านั้น แอปไม่แนะนำยาหรือขนาดยา และโค้ชแก้รายการของคุณไม่ได้ ถ้ามีคำถามเรื่องยาให้ถามแพทย์ผู้สั่ง
        </p>
        {a.meds.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มีรายการ</p>
        ) : (
          <ul className="divide-y divide-line">
            {a.meds.map((m) => {
              const thread = a.notes.filter((n) => n.med_id === m.id);
              const asked = thread.some((n) => n.ask && !n.resolved_at);
              return (
                <li key={m.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-start gap-2">
                    <MedSummary m={m} />
                    {asked && <Badge tone="yellow">โค้ชขอให้ตรวจสอบ</Badge>}
                    <MedEditToggle med={m} today={today} />
                    <form action={deleteMed}>
                      <input type="hidden" name="id" value={m.id} />
                      <ConfirmButton message={`ลบ ${m.name} และคอมเมนต์ทั้งหมดของรายการนี้?`} className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red"><Trash2 size={16} aria-label="ลบ" /></ConfirmButton>
                    </form>
                  </div>
                  <MedThread notes={thread} meId={me.id} names={names} />
                  {(thread.length > 0 || coach) && <MedNoteForm medId={m.id} coachView={false} asked={asked} />}
                </li>
              );
            })}
          </ul>
        )}
        {access && (
          <details className="border-t border-line">
            <summary className="cursor-pointer px-4 py-3 font-medium text-brand-ink">+ เพิ่มรายการ</summary>
            <div className="px-4 pb-4"><MedForm today={today} /></div>
          </details>
        )}
      </Panel>
    </div>
  );
}
