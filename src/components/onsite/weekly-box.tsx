import { Repeat2 } from "lucide-react";
import { DOW_TH, pickKey, pickText, weeklyOptions, type Pick } from "@/lib/standing";
import { clientStartWeekly, clientStopWeekly } from "@/actions/onsite";
import { SubmitButton } from "@/components/ui/submit-button";

/** จองประจำทุกสัปดาห์ on a pack (README 6.45): the rule running, or a form to start one */
export function WeeklyBox({ packId, starts, rule }: { packId: string; starts: number[]; rule: { id: string; picks: Pick[] } | null }) {
  if (rule) {
    return (
      <form action={clientStopWeekly} className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-soft px-3 py-2 text-sm">
        <input type="hidden" name="rule_id" value={rule.id} />
        <Repeat2 size={16} className="text-brand-ink" aria-hidden />
        <span className="min-w-0 flex-1">จองประจำทุกสัปดาห์ <b>{pickText(rule.picks)}</b> จนแพ็กหมด</span>
        <SubmitButton size="sm" variant="ghost" className="text-red" pendingText="กำลังหยุด…">หยุด</SubmitButton>
      </form>
    );
  }
  const options = weeklyOptions(starts);
  if (!options.length) return null;
  return (
    <details>
      <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-ink"><Repeat2 size={16} aria-hidden /> จองประจำทุกสัปดาห์</summary>
      <form action={clientStartWeekly} className="mt-2 flex flex-col gap-3 rounded-xl bg-surface-2 p-3">
        <input type="hidden" name="pack_id" value={packId} />
        <p className="text-xs text-muted">เลือกวันและเวลาที่มาเป็นประจำ (สูงสุด 4 วัน วันละ 1 เวลา) ระบบจองให้ทุกสัปดาห์จนแพ็กหมด สัปดาห์ไหนเทรนเนอร์ไม่ว่างจะข้ามไป เลื่อนหรือยกเลิกทีละนัดได้เหมือนเดิม</p>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">วันและเวลาประจำ</legend>
          {options.map((o) => (
            <label key={pickKey(o)} className="num inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:font-semibold has-[:checked]:text-white">
              <input type="checkbox" name="pick" value={pickKey(o)} className="sr-only" /> {DOW_TH[o.dow]} {o.time}
            </label>
          ))}
        </fieldset>
        <div><SubmitButton size="sm" pendingText="กำลังจอง…"><Repeat2 size={16} aria-hidden /> จองทุกสัปดาห์</SubmitButton></div>
      </form>
    </details>
  );
}
