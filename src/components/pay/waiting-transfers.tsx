import Link from "next/link";
import { ChevronRight, Clock3, Landmark, XCircle } from "lucide-react";
import { formatTHB } from "@/lib/format";
import { myWaitingTransfers } from "@/lib/transfer-data";
import type { TransferKind } from "@/lib/transfer";

/**
 * Purchases still waiting to be paid by transfer (README 6.63), with the way back to their transfer page: to pay, to see
 * that the slip is being checked, or to send a new one after it came back. Nothing shows when there is none.
 */
export async function WaitingTransfers({ userId, kinds }: { userId: string; kinds?: TransferKind[] }) {
  const list = (await myWaitingTransfers(userId).catch(() => [])).filter((t) => !kinds || kinds.includes(t.kind));
  if (!list.length) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="รายการรอโอนเงิน">
      {list.map((t) => {
        const state = t.slip === "submitted" ? { icon: Clock3, text: "ส่งสลิปแล้ว รอตรวจ", tone: "text-brand-ink" }
          : t.slip === "rejected" ? { icon: XCircle, text: "สลิปยังไม่ผ่าน แตะเพื่อแนบใหม่", tone: "text-red" }
          : { icon: Landmark, text: "รอโอนเงิน แตะเพื่อดูเลขบัญชีและ QR", tone: "text-ink" };
        const Icon = state.icon;
        return (
          <li key={t.id}>
            <Link href={`/pay/transfer/${t.id}`} className="flex items-center gap-3 rounded-[16px] border border-[#d9cff5] bg-brand-soft/50 px-4 py-3 hover:bg-brand-soft">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-brand"><Icon size={20} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{t.title}</span>
                <span className={`block text-[13px] ${state.tone}`}>{state.text}</span>
              </span>
              <span className="num shrink-0 font-semibold">{formatTHB(t.amountSatang, { decimals: t.amountSatang % 100 !== 0 })}</span>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
