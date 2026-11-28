import { formatThaiDate } from "@/lib/dates";
import { kindsOn, listedProviders, referrals } from "@/lib/wellness-data";
import { ANSWER, KIND, REF_STATUS } from "@/lib/wellness";
import { trainerRefer } from "@/actions/wellness";
import { Select, Textarea } from "@/components/ui/field";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

/**
 * ส่งต่อ (README 6.46): the trainer sends their client to a physio, a dietitian, a masseur or a yoga teacher, the
 * client agrees in the app first, and the provider answers how the client may train. Shows nothing while every
 * Wellness kind is switched off and nothing was sent before.
 */
export async function ReferBox({ trainerId, clientId, clientName, back }: { trainerId: string; clientId: string; clientName: string; back: string }) {
  const kinds = await kindsOn();
  const [list, sent] = await Promise.all([listedProviders(kinds), referrals({ client: clientId, from: trainerId })]);
  if (!list.length && !sent.length) return null;
  const first = clientName.split(" ")[0] || "ลูกค้า";
  return (
    <Panel id="refer">
      <PanelHeader title="ส่งต่อผู้เชี่ยวชาญ" action={<span className="text-xs text-muted">กายภาพ โภชนาการ นวด โยคะ</span>} />
      {sent.length > 0 && (
        <ul className="divide-y divide-line border-b border-line">
          {sent.slice(0, 6).map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-4 py-2.5 text-[15px]">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.provider?.name ?? "ผู้ให้บริการ"}</span>
                <span className="text-sm text-muted">{formatThaiDate(r.created_at.slice(0, 10))}</span>
                <Badge tone={r.status === "answered" ? (r.answer === "ok" ? "green" : r.answer === "rest" ? "red" : "yellow") : r.status === "declined" ? "neutral" : "blue"}>
                  {r.status === "answered" && r.answer ? ANSWER[r.answer] : REF_STATUS[r.status]}
                </Badge>
              </p>
              {r.status === "answered" && (r.answer_note || r.answer_until) && (
                <p className="rounded-md bg-surface-2 px-3 py-1.5 text-sm">{r.answer_note}{r.answer_until ? ` · ถึง ${formatThaiDate(r.answer_until)}` : ""}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && (
        <form action={trainerRefer} className="flex flex-col gap-3 p-4">
          <input type="hidden" name="client_id" value={clientId} />
          <input type="hidden" name="back" value={back} />
          <Select name="provider_id" required defaultValue="" aria-label="ผู้ให้บริการ">
            <option value="" disabled>เลือกผู้ให้บริการ</option>
            {kinds.map((k) => (
              <optgroup key={k} label={KIND[k].label}>
                {list.filter((p) => p.kind === k).map((p) => <option key={p.id} value={p.id}>{p.name}{p.area ? ` · ${p.area}` : ""}</option>)}
              </optgroup>
            ))}
          </Select>
          <Textarea name="reason" required minLength={5} maxLength={500} rows={2} placeholder={`เห็นอะไรตอนฝึก เช่น ${first}เจ็บเข่าขวาตอนสควอทลึก 2 สัปดาห์แล้ว`} aria-label="เหตุผลที่ส่งต่อ" />
          <label className="flex items-start gap-2 text-[15px]">
            <input type="checkbox" name="share_health" defaultChecked className="mt-1 size-4" />
            <span>ขอแชร์ประวัติสุขภาพ (เฉพาะกายภาพ/โภชนาการ)<span className="block text-xs text-muted">{first}เลือกเองตอนยินยอมว่าจะแชร์หรือไม่</span></span>
          </label>
          <SubmitButton size="sm" className="self-start">ส่งต่อ (รอ{first}ยินยอม)</SubmitButton>
          <p className="text-xs text-muted">เทรนเนอร์ไม่วินิจฉัยหรือรักษา ส่งต่อเมื่อมีอาการเจ็บ ปวด หรือต้องการผู้เชี่ยวชาญ ผู้ให้บริการจะแจ้งกลับว่าฝึกต่อได้แค่ไหน</p>
        </form>
      )}
    </Panel>
  );
}
