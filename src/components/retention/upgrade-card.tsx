// Offer to switch the running standard package to the athlete package now, paying only the difference for the days left.
import { Check, Crown } from "lucide-react";
import { upgradeToAthlete } from "@/actions/billing";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import type { UpgradeQuote } from "@/lib/upgrade";
import { SubmitButton } from "@/components/ui/submit-button";

const PERKS = ["บันทึกผลเลือด ระบบเทียบช่วงปกติให้", "บันทึกความดัน ดูค่าเฉลี่ย 7 วัน", "บันทึกยาตามใบสั่งแพทย์ โค้ชคอมเมนต์ได้", "แจ้งเตือนเมื่อค่าเกินเกณฑ์"];

export function UpgradeCard({ offer, renewalQueued }: { offer: UpgradeQuote; renewalQueued: boolean }) {
  const until = formatThaiDate(toLocalISODate(offer.until), "short");
  return (
    <section aria-labelledby="upgrade-title" className="overflow-hidden rounded-[16px] border border-brand/40 bg-surface">
      <div className="hero flex items-start gap-3 p-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/15"><Crown size={22} aria-hidden /></span>
        <div className="min-w-0">
          <h2 id="upgrade-title" className="text-[17px] font-semibold">อัปเกรดเป็นแพ็กนักกีฬาตอนนี้</h2>
          <p className="text-sm text-white/90">
            ใช้ได้ทันทีถึง {until} ({offer.daysLeft} วัน) วันหมดอายุเท่าเดิม จ่ายเฉพาะส่วนต่างของวันที่เหลือ
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <ul className="grid gap-1.5 text-[15px] sm:grid-cols-2">
          {PERKS.map((p) => (
            <li key={p} className="flex gap-2"><Check size={18} className="mt-0.5 shrink-0 text-green" aria-hidden /> {p}</li>
          ))}
        </ul>
        {renewalQueued && (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">แพ็กที่ต่ออายุไว้แล้วจะเริ่มหลัง {until} ตามเดิม และเป็นแพ็กแบบเดิม</p>
        )}
        <form action={upgradeToAthlete} className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="กำลังเปิดหน้าชำระเงิน…">
            อัปเกรดเป็น{offer.target.name} · <span className="num">{formatTHB(offer.amountSatang)}</span>
          </SubmitButton>
          <span className="text-xs text-muted">ราคาคำนวณใหม่ตอนกดชำระ ตามจำนวนวันที่เหลือจริง</span>
        </form>
      </div>
    </section>
  );
}
