import qrcode from "qrcode-generator";
import { formatThaiDate } from "@/lib/dates";
import { KIND_LABEL, type GymOrder } from "@/lib/gym";
import { Badge } from "@/components/ui/misc";

/** the QR the counter scans: just the 8-character code, so a USB/Bluetooth scanner can type it too */
export function Qr({ code }: { code: string }) {
  const qr = qrcode(0, "M");
  qr.addData(code);
  qr.make();
  // generated here from our own code string, not user HTML
  return <div className="size-40 shrink-0 rounded-lg bg-white p-1 [&>svg]:size-full" aria-label={`QR รหัส ${code}`} role="img" dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true }) }} />;
}

export function passState(o: Pick<GymOrder, "status" | "ends_on" | "starts_on" | "entries_total" | "entries_used">, today: string) {
  if (o.status === "refunded") return { live: false, label: "คืนเงินแล้ว", tone: "neutral" as const };
  if (o.ends_on && o.ends_on < today) return { live: false, label: "หมดอายุ", tone: "neutral" as const };
  if (o.entries_total != null && o.entries_used >= o.entries_total) return { live: false, label: "ใช้ครบแล้ว", tone: "neutral" as const };
  if (o.starts_on && o.starts_on > today) return { live: true, label: `เริ่ม ${formatThaiDate(o.starts_on)}`, tone: "blue" as const };
  return { live: true, label: "ใช้ได้", tone: "green" as const };
}

/** one bought pass in the buyer's app: QR + code for the counter, dates and entries left */
export function PassCard({ order, gymName, today }: { order: GymOrder; gymName: string; today: string }) {
  const s = passState(order, today);
  return (
    <article className={`flex flex-col gap-4 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 sm:flex-row sm:items-center ${s.live ? "" : "opacity-70"}`}>
      {s.live && <Qr code={order.code} />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold">{gymName}</h3>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <p className="text-[15px]">{order.name} <span className="text-sm text-muted">· {KIND_LABEL[order.kind]}</span></p>
        {order.starts_on && order.ends_on && (
          <p className="num mt-1 text-sm text-muted">
            {order.kind === "day" || order.kind === "pt" ? "ใช้ได้ถึง" : `${formatThaiDate(order.starts_on)} –`} {formatThaiDate(order.ends_on, "short")}
            {order.entries_total != null && ` · ใช้แล้ว ${order.entries_used}/${order.entries_total} ครั้ง`}
          </p>
        )}
        {s.live && (
          <p className="mt-2 text-sm">
            รหัสที่เคาน์เตอร์ <span className="num rounded bg-surface-2 px-2 py-0.5 text-base font-semibold tracking-[0.2em]">{order.code}</span>
          </p>
        )}
      </div>
    </article>
  );
}
