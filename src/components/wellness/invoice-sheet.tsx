import { business } from "@/lib/business";
import { formatTHB } from "@/lib/format";
import { formatThaiDate } from "@/lib/dates";
import type { invoiceFull } from "@/lib/wellness-data";
import { INVOICE_STATUS, KIND, monthTh, overdue } from "@/lib/wellness";
import { Logo } from "@/components/brand";

const thDate = (iso: string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "2-digit" }).format(new Date(iso));

/**
 * The monthly fee invoice a Wellness shop pays ฟิตเป้า (README 6.47), printable. Not a tax invoice: the receipt or
 * tax invoice for the payment is issued apart (by the accountant) once VAT registration applies.
 */
export function InvoiceSheet({ data, today }: { data: NonNullable<Awaited<ReturnType<typeof invoiceFull>>>; today: string }) {
  const { i, provider, visits } = data;
  const b = business();
  const payTo = process.env.WELLNESS_PAY_TO?.trim();
  const late = overdue(i, today);
  return (
    <article className="relative rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6 print:border-0 print:p-0 md:p-8">
      {i.status !== "issued" || late ? (
        <span className={`absolute top-6 right-6 rotate-[-8deg] rounded-md border-2 px-3 py-1 text-lg font-bold ${i.status === "paid" ? "border-green text-green" : "border-red text-red"}`}>
          {late ? "เกินกำหนดชำระ" : INVOICE_STATUS[i.status]}
        </span>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <Logo height={30} />
          <p className="mt-3 font-semibold">{b.name}</p>
          <p className="max-w-xs text-sm text-muted">{b.address}</p>
          {b.taxId && <p className="text-sm text-muted">เลขประจำตัวผู้เสียภาษี {b.taxId}</p>}
          <p className="text-sm text-muted">{b.email}{b.phone ? ` · ${b.phone}` : ""}</p>
        </div>
        <div className="sm:text-right">
          <h1 className="text-xl font-semibold">ใบแจ้งหนี้ค่าธรรมเนียม</h1>
          <p className="mt-1 text-sm">เลขที่ <span className="num font-medium">{i.no}</span></p>
          <p className="text-sm">วันที่ {formatThaiDate(i.issued_at.slice(0, 10))}</p>
          <p className="text-sm font-medium">ชำระภายใน {formatThaiDate(i.due_on)}</p>
        </div>
      </header>

      <section className="grid gap-3 py-5 text-[15px] sm:grid-cols-2">
        <div>
          <p className="text-sm text-muted">เรียกเก็บจาก</p>
          <p className="font-medium">{provider?.name ?? "-"}</p>
          {provider?.address && <p className="text-sm text-muted">{provider.address}</p>}
          {provider && <p className="text-sm text-muted">{KIND[provider.kind].label}</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-sm text-muted">รอบ</p>
          <p className="font-medium">{monthTh(i.period_end.slice(0, 7))}</p>
          <p className="text-sm text-muted">นัดที่เสร็จถึง {formatThaiDate(i.period_end)} ที่ยังไม่เคยเรียกเก็บ</p>
        </div>
      </section>

      {i.status === "void" ? (
        <p className="rounded-md bg-red-soft px-3 py-2 text-[15px] text-red">ยกเลิกแล้ว: {i.void_reason}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[15px]">
            <thead className="border-y border-line text-left text-sm text-muted">
              <tr><th className="py-2 font-medium">วันที่</th><th className="py-2 font-medium">ลูกค้า · บริการ</th><th className="py-2 text-right font-medium">ราคา</th><th className="py-2 text-right font-medium">%</th><th className="py-2 text-right font-medium">ค่าธรรมเนียม</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visits.map((v) => (
                <tr key={v.id}>
                  <td className="num py-2 whitespace-nowrap">{thDate(v.starts_at)}</td>
                  <td className="py-2">{v.client} · {v.service}</td>
                  <td className="num py-2 text-right">{formatTHB(v.price_satang)}</td>
                  <td className="num py-2 text-right">{v.fee_pct}</td>
                  <td className="num py-2 text-right">{formatTHB(v.fee)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line">
              <tr><td colSpan={2} className="pt-3 text-muted">{i.visits} นัด · ยอดที่ลูกค้าชำระร้าน</td><td className="num pt-3 text-right text-muted">{formatTHB(i.sales_satang)}</td><td /><td /></tr>
              <tr className="font-semibold"><td colSpan={4} className="pt-2">ค่าธรรมเนียมที่ต้องชำระ</td><td className="num pt-2 text-right text-lg">{formatTHB(i.fee_satang)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <footer className="mt-8 flex flex-col gap-1 border-t border-line pt-4 text-sm text-muted">
        {i.status === "paid" ? (
          <p className="font-medium text-green">ได้รับชำระแล้ว {i.paid_at ? formatThaiDate(i.paid_at.slice(0, 10)) : ""}{i.paid_ref ? ` · อ้างอิง ${i.paid_ref}` : ""}</p>
        ) : i.status === "issued" ? (
          <p className="text-ink">ชำระโดยโอนเข้า: {payTo || "ทีมงานจะแจ้งช่องทางชำระ"} · แจ้งสลิปกับทีมงานพร้อมเลขที่ {i.no}</p>
        ) : null}
        <p>ค่าธรรมเนียมตามสัญญาผู้ให้บริการ คิดจากนัดที่ทำผ่านแอปฟิตเป้าและบันทึกว่าเสร็จแล้ว ราคาและ % ตามวันที่จอง</p>
        <p>เอกสารนี้ไม่ใช่ใบกำกับภาษี{b.vatRegistered ? " ใบกำกับภาษีออกให้เมื่อได้รับชำระ" : ""}</p>
      </footer>
    </article>
  );
}
