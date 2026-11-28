import { ChevronDown } from "lucide-react";
import { formatThaiDate } from "@/lib/dates";
import { KIND_LABEL, type GymOrder } from "@/lib/gym";
import { Qr, passState } from "@/components/gyms/pass-card";

const FACE: Record<GymOrder["kind"], string> = {
  member: "linear-gradient(135deg, #321574 0%, #6a3fe3 100%)",
  trainer: "linear-gradient(135deg, #321574 0%, #6a3fe3 100%)",
  day: "linear-gradient(135deg, #ff5a36 0%, #c63f1d 100%)",
  pt: "linear-gradient(135deg, #147d50 0%, #0e5a3a 100%)",
};

/**
 * A gym pass in กระเป๋าของฉัน (README 6.50): a card face (gym, what it is, dates, entries left) that opens to the QR and
 * the 8-character code for the counter. The one to use today starts open.
 */
export function WalletPass({ order, gymName, today, open = false }: { order: GymOrder; gymName: string; today: string; open?: boolean }) {
  const s = passState(order, today);
  const left = order.entries_total != null ? order.entries_total - order.entries_used : null;
  const dates = order.starts_on && order.ends_on
    ? order.kind === "day" ? (order.starts_on === today ? "ใช้ได้วันนี้" : `ใช้ได้ ${formatThaiDate(order.ends_on, "short")}`) : `${formatThaiDate(order.starts_on)} – ${formatThaiDate(order.ends_on, "short")}`
    : null;
  return (
    <details id={`pass-${order.id}`} open={open} className="group scroll-mt-20 overflow-hidden rounded-[20px] bg-surface shadow-[var(--shadow-card)]">
      <summary className="flex cursor-pointer list-none flex-col gap-3 p-4 text-white [&::-webkit-details-marker]:hidden" style={{ background: FACE[order.kind] }}>
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-medium tracking-wide text-white/80">{KIND_LABEL[order.kind]}</span>
            <span className="block truncate font-display text-[20px] leading-tight font-semibold">{gymName}</span>
          </span>
          <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-0.5 text-[12px] font-semibold">{s.label}</span>
        </span>
        <span className="flex items-end gap-3">
          <span className="min-w-0 flex-1 text-[14px] text-white/90">
            <span className="block truncate font-medium text-white">{order.name}</span>
            <span className="num block truncate">{[dates, left != null ? `เหลือ ${left}/${order.entries_total} ครั้ง` : null].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-navy">
            <span className="group-open:hidden">แสดง QR</span><span className="hidden group-open:inline">ซ่อน QR</span>
            <ChevronDown size={15} className="transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </span>
      </summary>
      <div className="flex flex-col items-center gap-2 p-4">
        <Qr code={order.code} />
        <p className="text-sm text-muted">ให้พนักงานสแกน หรือบอกรหัส</p>
        <p className="num rounded-lg bg-surface-2 px-3 py-1 text-[20px] font-semibold tracking-[0.25em]">{order.code}</p>
      </div>
    </details>
  );
}
