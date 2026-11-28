import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { adminProviders, invoices, unbilled } from "@/lib/wellness-data";
import { DUE_DAYS, INVOICE_STATUS, isMonth, monthEnd, monthTh, overdue, prevMonth } from "@/lib/wellness";
import { adminWellnessIssue, adminWellnessPaid, adminWellnessVoid } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Input } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "วางบิล Wellness" };

const SHOW = { all: "ทั้งหมด", issued: "รอชำระ", late: "เกินกำหนด", paid: "ชำระแล้ว", void: "ยกเลิก" } as const;

/**
 * หลังบ้าน → Wellness → วางบิล (README 6.47): issue each shop's fee invoice once a month, record the transfer,
 * void a wrong one (its visits go back to be billed again). Admins only; numbers come from the database function.
 */
export default async function AdminWellnessBilling({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; month?: string; show?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = todayISO();
  const month = isMonth(sp.month) ? sp.month : prevMonth(today);
  const ended = monthEnd(month) < today;
  const show = (sp.show && sp.show in SHOW ? sp.show : "all") as keyof typeof SHOW;
  const [todo, all, { rows: shops }] = await Promise.all([unbilled(month), invoices(), adminProviders()]);
  const shop = new Map(shops.map((p) => [p.id, p]));
  const pending = [...(todo ?? new Map()).entries()].map(([id, t]) => ({ id, ...t, name: shop.get(id)?.name ?? "-", owner: !!shop.get(id)?.owner_id })).sort((a, b) => b.fee - a.fee);
  const open = all.filter((i) => i.status === "issued");
  const late = open.filter((i) => overdue(i, today));
  const list = all.filter((i) => (show === "all" ? true : show === "late" ? overdue(i, today) : i.status === show));
  const sum = (xs: { fee_satang: number }[]) => xs.reduce((n, i) => n + i.fee_satang, 0);
  const here = `/admin/wellness/billing?month=${month}`;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/wellness" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> Wellness</Link>
      <PageHeader title="วางบิล Wellness" description="ร้านเก็บเงินลูกค้าเอง ฟิตเป้าออกใบแจ้งหนี้ค่าธรรมเนียมเดือนละครั้ง จากนัดที่เสร็จแล้ว ร้านโอนแล้วบันทึกรับชำระ" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {todo === null && <p role="alert" className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">ยังไม่ได้รันไฟล์ SQL 20261211000000_wellness_billing.sql ใน Supabase</p>}

      <Panel className="grid grid-cols-3 divide-x divide-line text-center">
        <div className="p-3"><p className="num text-xl font-semibold">{formatTHB(sum(open))}</p><p className="text-xs text-muted">รอชำระ ({open.length} ใบ)</p></div>
        <div className="p-3"><p className={`num text-xl font-semibold ${late.length ? "text-red" : ""}`}>{formatTHB(sum(late))}</p><p className="text-xs text-muted">เกินกำหนด ({late.length} ใบ)</p></div>
        <div className="p-3"><p className="num text-xl font-semibold text-green">{formatTHB(sum(all.filter((i) => i.status === "paid" && (i.paid_at ?? "").slice(0, 4) === today.slice(0, 4))))}</p><p className="text-xs text-muted">รับแล้วปีนี้</p></div>
      </Panel>

      <Panel>
        <PanelHeader
          title={`รอวางบิล · ${monthTh(month)}`}
          action={
            <form className="flex items-center gap-2" action="/admin/wellness/billing">
              <Input type="month" name="month" defaultValue={month} max={prevMonth(today)} aria-label="เดือน" className="h-8 w-40 text-sm" />
              <button type="submit" className={buttonClass("secondary", "sm")}>ดู</button>
            </form>
          }
        />
        {!ended && <p className="border-b border-line bg-yellow-soft px-4 py-2 text-sm">เดือนนี้ยังไม่จบ ออกใบแจ้งหนี้ได้ตั้งแต่ {formatThaiDate(nextDay(monthEnd(month)))}</p>}
        {pending.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีนัดที่ต้องวางบิลถึงสิ้น{monthTh(month)}</p> : (
          <>
            <ul className="divide-y divide-line">
              {pending.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <Link href={`/admin/wellness/${r.id}`} className="min-w-0 flex-1 font-medium hover:underline">{r.name}</Link>
                  {!r.owner && <Badge>ไม่มีบัญชีร้าน ส่งใบเอง</Badge>}
                  {r.oldest.slice(0, 7) < month && <Badge tone="yellow">รวมนัดเดือนก่อนที่ปิดช้า</Badge>}
                  <span className="num text-sm text-muted">{r.visits} นัด · ยอด {formatTHB(r.sales)}</span>
                  <span className="num w-24 text-right font-semibold">{formatTHB(r.fee)}</span>
                  {ended && (
                    <form action={adminWellnessIssue}>
                      <input type="hidden" name="month" value={month} />
                      <input type="hidden" name="provider_id" value={r.id} />
                      <SubmitButton size="sm" variant="secondary" pendingText="กำลังออก…">ออกใบแจ้งหนี้</SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {ended && (
              <form action={adminWellnessIssue} className="flex flex-wrap items-center gap-3 border-t border-line p-4">
                <input type="hidden" name="month" value={month} />
                <label className="flex items-center gap-2 text-sm">ชำระภายใน<Input name="due_days" type="number" min={1} max={60} defaultValue={DUE_DAYS} className="h-8 w-16" /> วัน</label>
                <span className="ml-auto num text-sm text-muted">รวม {formatTHB(pending.reduce((n, r) => n + r.fee, 0))}</span>
                <SubmitButton size="sm" pendingText="กำลังออก…">ออกให้ทุกร้าน ({pending.length})</SubmitButton>
                <p className="w-full text-xs text-muted">ร้านที่มีบัญชีได้แจ้งเตือนพร้อมลิงก์ใบแจ้งหนี้ นัดในใบถูกล็อก แก้ราคา/สถานะไม่ได้จนกว่าจะยกเลิกใบ</p>
              </form>
            )}
          </>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          title="ใบแจ้งหนี้"
          action={<span className="flex flex-wrap gap-2 text-sm">{(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => <Link key={k} href={`${here}&show=${k}`} className={show === k ? "font-semibold text-brand-ink" : "text-muted"}>{SHOW[k]}</Link>)}</span>}
        />
        {list.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {list.map((i) => {
              const isLate = overdue(i, today);
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-[15px]">
                  <Link href={`/admin/wellness/billing/${i.id}`} className="num font-medium text-brand-ink hover:underline">{i.no}</Link>
                  <span className="min-w-0 flex-1">{shop.get(i.provider_id)?.name ?? "-"} <span className="text-sm text-muted">· {monthTh(i.period_end.slice(0, 7))} · {i.visits} นัด</span></span>
                  <span className="num font-semibold">{formatTHB(i.fee_satang)}</span>
                  <Badge tone={i.status === "paid" ? "green" : i.status === "void" ? "neutral" : isLate ? "red" : "yellow"}>
                    {isLate ? `เกินกำหนด (${formatThaiDate(i.due_on)})` : i.status === "issued" ? `รอชำระ ถึง ${formatThaiDate(i.due_on)}` : INVOICE_STATUS[i.status]}
                  </Badge>
                  {i.status === "issued" && (
                    <div className="flex w-full flex-wrap gap-2">
                      <details className="min-w-0 flex-1">
                        <summary className="cursor-pointer text-sm font-medium text-green">บันทึกรับชำระ</summary>
                        <form action={adminWellnessPaid} className="mt-2 flex flex-wrap gap-2">
                          <input type="hidden" name="invoice_id" value={i.id} />
                          <input type="hidden" name="back" value={here} />
                          <Input name="paid_on" type="date" defaultValue={today} max={today} aria-label="วันที่ได้รับ" className="h-9 w-40" />
                          <Input name="paid_ref" required minLength={3} maxLength={100} placeholder="อ้างอิงการโอน เช่น KBank ···1234 14:20" aria-label="อ้างอิงการโอน" className="h-9 min-w-0 flex-1" />
                          <SubmitButton size="sm" variant="success">บันทึก</SubmitButton>
                        </form>
                      </details>
                      <details>
                        <summary className="cursor-pointer text-sm font-medium text-red">ยกเลิกใบ</summary>
                        <form action={adminWellnessVoid} className="mt-2 flex flex-wrap gap-2">
                          <input type="hidden" name="invoice_id" value={i.id} />
                          <input type="hidden" name="back" value={here} />
                          <Input name="reason" required minLength={3} maxLength={200} placeholder="เหตุผล เช่น ราคานัดผิด" aria-label="เหตุผลที่ยกเลิก" className="h-9 w-56" />
                          <ConfirmButton message={`ยกเลิก ${i.no}? นัดในใบกลับไปรอวางบิล แก้แล้วออกใบใหม่ได้`} className={buttonClass("secondary", "sm", "text-red")}>ยกเลิก</ConfirmButton>
                        </form>
                      </details>
                    </div>
                  )}
                  {i.status === "paid" && <span className="w-full text-xs text-muted">รับ {i.paid_at ? formatThaiDate(i.paid_at.slice(0, 10)) : ""} · {i.paid_ref}</span>}
                  {i.status === "void" && <span className="w-full text-xs text-muted">{i.void_reason}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
