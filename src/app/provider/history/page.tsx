import { getCurrentProfile } from "@/lib/auth";
import { formatDateTime, formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import Link from "next/link";
import { invoices, ownedProviders, providerBookings, referrals } from "@/lib/wellness-data";
import { ANSWER, feeOf, feeTotal, INVOICE_STATUS, monthTh, overdue, STATUS_TH } from "@/lib/wellness";
import { providerPrivateNote } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ประวัติและค่าธรรมเนียม" };

/** past visits with the provider's own notes, and what ฟิตเป้า bills this month */
export default async function ProviderHistory({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = (await getCurrentProfile())!;
  const sp = await searchParams;
  const ps = await ownedProviders(me.id);
  const ids = ps.map((p) => p.id);
  const [past, refs, bills] = await Promise.all([providerBookings(ids, null, 100), referrals({ providers: ids }), invoices({ providers: ids }, 24)]);
  const today = todayISO();
  const month = today.slice(0, 7);
  const m = feeTotal(past.filter((b) => b.starts_at.slice(0, 7) === month));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ประวัติและค่าธรรมเนียม" description={`ค่าธรรมเนียมฟิตเป้า ${ps.map((p) => `${p.fee_pct}%`).join(" / ")} ของนัดที่เสร็จ · วางบิลสิ้นเดือน`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <Panel className="grid grid-cols-3 divide-x divide-line text-center">
        <div className="p-3"><p className="num text-xl font-semibold">{m.count}</p><p className="text-xs text-muted">นัดที่เสร็จเดือนนี้</p></div>
        <div className="p-3"><p className="num text-xl font-semibold">{formatTHB(m.sales)}</p><p className="text-xs text-muted">ยอดที่เก็บจากลูกค้า</p></div>
        <div className="p-3"><p className="num text-xl font-semibold">{formatTHB(m.fee)}</p><p className="text-xs text-muted">ค่าธรรมเนียมเดือนนี้</p></div>
      </Panel>

      {bills.length > 0 && (
        <Panel>
          <PanelHeader title="ใบแจ้งหนี้ค่าธรรมเนียม" />
          <ul className="divide-y divide-line">
            {bills.filter((i) => i.status !== "void").map((i) => (
              <li key={i.id}>
                <Link href={`/provider/invoice/${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[15px] hover:bg-surface-2">
                  <span className="num font-medium">{i.no}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted">{monthTh(i.period_end.slice(0, 7))} · {i.visits} นัด</span>
                  <span className="num font-semibold">{formatTHB(i.fee_satang)}</span>
                  <Badge tone={i.status === "paid" ? "green" : overdue(i, today) ? "red" : "yellow"}>{overdue(i, today) ? "เกินกำหนดชำระ" : i.status === "issued" ? `ชำระภายใน ${formatThaiDate(i.due_on)}` : INVOICE_STATUS[i.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="นัดที่ผ่านมา" />
        {past.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {past.map((b) => (
              <li key={b.id} className="flex flex-col gap-1.5 px-4 py-3">
                <p className="flex flex-wrap items-center gap-x-2 text-[15px]">
                  <span className="text-sm text-muted">{formatDateTime(b.starts_at)}</span>
                  <span className="font-medium">{b.client}</span>
                  <span className="text-sm text-muted">· {b.service} · {formatTHB(b.price_satang)}{b.status === "done" ? ` · ค่าธรรมเนียม ${formatTHB(feeOf(b))}` : ""}</span>
                  <Badge tone={b.status === "done" ? "green" : b.status === "booked" ? "yellow" : "neutral"}>{b.status === "booked" ? "ยังไม่ปิด" : STATUS_TH[b.status]}</Badge>
                </p>
                {b.provider_note && <p className="text-sm">คำแนะนำที่ให้ลูกค้า: {b.provider_note}</p>}
                {b.status === "done" && (
                  <form action={providerPrivateNote} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="booking_id" value={b.id} />
                    <Textarea name="private_note" maxLength={2000} rows={1} defaultValue={b.private_note ?? ""} placeholder="บันทึกของร้าน (เห็นเฉพาะร้าน)" aria-label="บันทึกของร้าน" className="min-w-0 flex-1" />
                    <SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {refs.some((r) => r.status === "answered") && (
        <Panel>
          <PanelHeader title="ที่ตอบเทรนเนอร์ไปแล้ว" />
          <ul className="divide-y divide-line">
            {refs.filter((r) => r.status === "answered").map((r) => (
              <li key={r.id} className="px-4 py-2.5 text-[15px]">{r.client} · {r.trainer}: <span className="font-medium">{r.answer ? ANSWER[r.answer] : ""}</span>{r.answer_note ? ` · ${r.answer_note}` : ""}</li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
