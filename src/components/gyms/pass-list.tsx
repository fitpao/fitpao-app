import { todayISO } from "@/lib/dates";
import type { MyOrder } from "@/lib/gym-data";
import { PassCard, passState } from "./pass-card";

/** the buyer's gym passes: live ones with their QR first, used or expired ones folded away */
export function PassList({ orders }: { orders: MyOrder[] }) {
  const today = todayISO();
  const live = orders.filter((o) => passState(o, today).live);
  const old = orders.filter((o) => !passState(o, today).live);
  return (
    <div className="flex flex-col gap-3">
      {live.length === 0 ? <p className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 text-[15px] text-muted">ยังไม่มีบัตรที่ใช้ได้</p> : live.map((o) => <PassCard key={o.id} order={o} gymName={o.gym?.name ?? "ยิม"} today={today} />)}
      {old.length > 0 && (
        <details className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">บัตรที่ใช้แล้วหรือหมดอายุ ({old.length})</summary>
          <div className="flex flex-col gap-3 border-t border-line p-3">{old.map((o) => <PassCard key={o.id} order={o} gymName={o.gym?.name ?? "ยิม"} today={today} />)}</div>
        </details>
      )}
    </div>
  );
}
