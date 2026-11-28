// Renewal reminder for the client: shows 14 days before the paid period ends (or once it has ended),
// one tap renews the same package. Server component: posts straight to the checkout action.
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { choosePackage } from "@/actions/billing";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { signed } from "@/lib/report";
import type { Membership } from "@/lib/subscription";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";
import { canSellTier } from "@/lib/switches";
import { priceForClient } from "@/lib/coach-prices-data";

export async function RenewCard({ clientId, member, workoutsDone, weightDelta }: { clientId: string; member: Membership; workoutsDone?: number; weightDelta?: number | null }) {
  const pkg = member.renewPackage;
  if (!(member.renewDue || member.expired) || !pkg) return null;
  // the price of the day: the coach's approved price if they have one (README 6.31)
  const price = await priceForClient(clientId, pkg);
  const urgent = member.expired || member.daysLeft <= 3;
  // a package that is not on sale right now (athlete while its switch is off) cannot be renewed in one tap: pick from the list instead
  const oneTap = await canSellTier(pkg.tier);
  return (
    <section aria-labelledby="renew-title" className={`rounded-[14px] border bg-surface ${urgent ? "border-red/40" : "border-line"}`}>
      <div className="flex items-start gap-3 p-4">
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${urgent ? "bg-red-soft text-red" : "bg-yellow-soft text-ink"}`}>
          <CalendarClock size={22} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="renew-title" className="text-[17px] font-semibold">
            {member.expired ? `แพ็กเกจ${pkg.name}หมดแล้ว` : member.daysLeft <= 1 ? "แพ็กเกจหมดพรุ่งนี้" : `แพ็กเกจเหลืออีก ${member.daysLeft} วัน`}
          </h2>
          <p className="text-sm text-muted">
            {member.expired
              ? "ต่ออายุเพื่อรับโปรแกรม แผนอาหาร และให้โค้ชดูแลต่อ"
              : `หมด ${formatThaiDate(toLocalISODate(member.until!), "short")} ต่ออายุตอนนี้ แผนจะต่อเนื่องไม่สะดุด และวันที่เหลือไม่หาย`}
          </p>
          {!!workoutsDone && (
            <p className="mt-2 text-sm">
              ตั้งแต่เริ่มกับโค้ช ฝึกไปแล้ว <b className="num">{workoutsDone}</b> ครั้ง
              {weightDelta ? <> · น้ำหนัก <b className="num">{signed(weightDelta)} kg</b></> : null}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        {oneTap ? (
          <>
            <form action={choosePackage}>
              <input type="hidden" name="package_id" value={pkg.id} />
              <SubmitButton pendingText="กำลังเปิดหน้าชำระเงิน…">
                ต่อ{pkg.name} · <span className="num">{formatTHB(price)}</span>
              </SubmitButton>
            </form>
            <Link href="/client/billing" className={buttonClass("secondary")}>ดูแพ็กเกจอื่น</Link>
          </>
        ) : (
          <Link href="/client/billing" className={buttonClass("primary")}>เลือกแพ็กเกจต่ออายุ</Link>
        )}
      </div>
    </section>
  );
}
