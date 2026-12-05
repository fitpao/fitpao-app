import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, Download, Info, Minus } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { loadRank } from "@/lib/rank";
import { trainerIncome } from "@/lib/wallet-data";
import { CHANNEL_LABEL, CHANNELS, monthOf } from "@/lib/wallet";
import { bookLines, bookMonths, yearMonths, type PayoutLite } from "@/lib/account-book";
import { monthLabel } from "@/lib/admin-stats";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "สมุดบัญชีรายรับ" };

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "brand" | "red" }) {
  return (
    <div className={`rounded-[12px] border px-4 py-3 ${tone === "brand" ? "border-brand/30 bg-brand-soft" : "border-line bg-surface"}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className={`num font-display text-2xl font-semibold ${tone === "red" ? "text-red" : tone === "brand" ? "text-brand-ink" : ""}`}>{value}</p>
      {sub && <p className="num text-xs text-muted">{sub}</p>}
    </div>
  );
}

/**
 * สมุดบัญชีรายรับ (README 6.67): the wallet as an account book. A year at a glance (clients paid, fee, costs, net,
 * withdrawn) by month, and one month line by line with a running balance. Read only: the same rows as the wallet.
 */
export default async function AccountBookPage({ searchParams }: { searchParams: Promise<{ y?: string; m?: string }> }) {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const sp = await searchParams;
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const { feePct, holdDays } = await loadRank(supabase, trainer.id);
  const [income, { data: outs }] = await Promise.all([
    trainerIncome(trainer.id, { feePct, holdDays }, 2000),
    supabase.from("payouts").select("id, amount_satang, status, requested_at, paid_at").eq("trainer_id", trainer.id).order("requested_at", { ascending: false }).limit(2000),
  ]);
  const payouts = (outs ?? []) as PayoutLite[];
  const first = [...income.map((r) => monthOf(r.at)), ...payouts.map((p) => monthOf(p.requested_at))].sort()[0] ?? thisMonth;
  const years = Array.from({ length: Number(thisMonth.slice(0, 4)) - Number(first.slice(0, 4)) + 1 }, (_, i) => Number(thisMonth.slice(0, 4)) - i);
  const year = years.includes(Number(sp.y)) ? Number(sp.y) : years[0];
  const months = yearMonths(year, thisMonth);
  const { rows, total } = bookMonths(income, payouts, months);
  const month = months.includes(sp.m ?? "") ? sp.m! : months.at(-1)!;
  const m = rows.find((r) => r.month === month)!;
  const detail = bookLines(income, payouts, month);
  const href = (o: { y?: number; m?: string }) => `/trainer/earnings/book?${new URLSearchParams({ y: String(o.y ?? year), ...(o.m ? { m: o.m } : {}) })}`;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/trainer/earnings" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> กระเป๋ารายได้</Link>
      <PageHeader title="สมุดบัญชีรายรับ" description="สรุปรายรับทุกช่องทางแบบบัญชี: ลูกค้าจ่าย หักค่าธรรมเนียมและค่าใช้จ่าย เหลือรับสุทธิ และยอดที่ถอนเข้าธนาคาร นับตามวันที่ลูกค้าจ่าย (เวลาไทย)" />

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="ปี" className="flex gap-1 rounded-[12px] bg-surface-2 p-1">
          {years.map((y) => <Link key={y} href={href({ y })} aria-current={y === year ? "page" : undefined} className={`rounded-[9px] px-3 py-1.5 text-sm ${y === year ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>ปี {y + 543}</Link>)}
        </nav>
        <Link href="/trainer/receipts" className={buttonClass("ghost", "md", "ml-auto")}>ใบเสร็จที่ออกให้ลูกค้า</Link>
        <a href={`/trainer/earnings/book/export?y=${year}`} className={buttonClass("secondary", "md")}><Download size={16} aria-hidden /> ดาวน์โหลด CSV ปี {year + 543}</a>
      </div>

      <section aria-label={`สรุปปี ${year + 543}`} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="ลูกค้าจ่ายรวม" value={formatTHB(total.gross)} sub={`${total.count} รายการ`} />
        <Tile label="ค่าธรรมเนียมแพลตฟอร์ม" value={formatTHB(total.fee)} sub={total.gross ? `${((total.fee / total.gross) * 100).toFixed(1)}% ของยอดขาย` : undefined} />
        <Tile label="รายรับสุทธิ" value={formatTHB(total.net, { decimals: true })} sub={total.costs ? `หักค่าเข้ายิม ${formatTHB(total.costs)} แล้ว` : "หลังหักค่าธรรมเนียม"} tone="brand" />
        <Tile label="ถอนเข้าธนาคารแล้ว" value={formatTHB(total.withdrawn)} />
      </section>

      <Panel>
        <PanelHeader title={`รายเดือน ปี ${year + 543}`} action={<span className="text-xs text-muted">แตะเดือนเพื่อดูรายการ</span>} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr><th className="px-4 py-2 font-medium">เดือน</th><th className="px-3 py-2 text-right font-medium">รายการ</th><th className="px-3 py-2 text-right font-medium">ลูกค้าจ่าย</th><th className="px-3 py-2 text-right font-medium">ค่าธรรมเนียม</th><th className="px-3 py-2 text-right font-medium">ค่าใช้จ่าย</th><th className="px-3 py-2 text-right font-medium">รับสุทธิ</th><th className="px-4 py-2 text-right font-medium">ถอนแล้ว</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...rows].reverse().map((r) => (
                <tr key={r.month} className={r.month === month ? "bg-brand-soft/60" : "hover:bg-surface-2"}>
                  <td className="px-4 py-2.5"><Link href={`${href({ m: r.month })}#lines`} className="font-medium underline-offset-4 hover:underline" aria-current={r.month === month ? "true" : undefined}>{monthLabel(r.month)}</Link></td>
                  <td className="num px-3 py-2.5 text-right text-muted">{r.count || "–"}</td>
                  <td className="num px-3 py-2.5 text-right">{r.gross ? formatTHB(r.gross) : "–"}</td>
                  <td className="num px-3 py-2.5 text-right text-muted">{r.fee ? `−${formatTHB(r.fee)}` : "–"}</td>
                  <td className="num px-3 py-2.5 text-right text-muted">{r.costs ? `−${formatTHB(r.costs)}` : "–"}</td>
                  <td className="num px-3 py-2.5 text-right font-semibold">{r.net ? formatTHB(r.net, { decimals: true }) : "–"}</td>
                  <td className="num px-4 py-2.5 text-right">{r.withdrawn ? formatTHB(r.withdrawn) : "–"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-line font-semibold">
              <tr><td className="px-4 py-2.5">รวมปี {year + 543}</td><td className="num px-3 py-2.5 text-right">{total.count}</td><td className="num px-3 py-2.5 text-right">{formatTHB(total.gross)}</td><td className="num px-3 py-2.5 text-right">−{formatTHB(total.fee)}</td><td className="num px-3 py-2.5 text-right">{total.costs ? `−${formatTHB(total.costs)}` : "–"}</td><td className="num px-3 py-2.5 text-right">{formatTHB(total.net, { decimals: true })}</td><td className="num px-4 py-2.5 text-right">{formatTHB(total.withdrawn)}</td></tr>
            </tfoot>
          </table>
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-4 py-3 text-xs text-muted">
          {CHANNELS.filter((c) => total.byChannel[c]).map((c) => <li key={c} className="num">{CHANNEL_LABEL[c]} {formatTHB(total.byChannel[c])}</li>)}
        </ul>
      </Panel>

      <Panel id="lines">
        <PanelHeader title={`รายการ ${monthLabel(month)}`} action={<span className="num text-xs text-muted">สุทธิ {formatTHB(m.net, { decimals: true })}</span>} />
        <div className="flex items-center justify-between border-b border-line bg-surface-2 px-4 py-2 text-sm"><span className="text-muted">ยอดยกมา</span><span className="num font-medium">{formatTHB(detail.opening, { decimals: true })}</span></div>
        {detail.lines.length === 0 ? (
          <div className="p-4"><EmptyState title="เดือนนี้ยังไม่มีรายการ" /></div>
        ) : (
          <ul className="divide-y divide-line">
            {detail.lines.map((l) => {
              const Ic = l.kind === "in" ? ArrowDownLeft : l.kind === "out" ? ArrowUpRight : Minus;
              return (
                <li key={l.id} className="flex items-start gap-3 px-4 py-3">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${l.kind === "in" ? "bg-brand-soft text-brand-ink" : "bg-surface-2 text-muted"}`}><Ic size={18} aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{l.title} <span className="font-normal text-muted">· {l.detail}</span></p>
                    <p className="num text-xs text-muted">{formatDateTime(l.at)}{l.channel ? ` · ${CHANNEL_LABEL[l.channel]}` : ""}{l.kind === "in" ? ` · ลูกค้าจ่าย ${formatTHB(l.gross)} · ค่าธรรมเนียม ${formatTHB(l.fee, { decimals: true })}` : ""}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`num font-semibold ${l.amount < 0 ? "text-ink" : "text-brand-ink"}`}>{l.amount < 0 ? "−" : "+"}{formatTHB(Math.abs(l.amount), { decimals: true })}</p>
                    <p className="num text-xs text-muted">{l.kind === "out" && l.status !== "paid" ? "รอโอน" : `คงเหลือ ${formatTHB(l.balance, { decimals: true })}`}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex items-center justify-between border-t border-line bg-surface-2 px-4 py-2 text-sm"><span className="text-muted">ยอดยกไป</span><span className="num font-semibold">{formatTHB(detail.closing, { decimals: true })}</span></div>
      </Panel>

      <p className="flex items-start gap-2 text-xs text-muted">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
        สมุดนี้ช่วยดูภาพรวมรายรับ ไม่ใช่เอกสารภาษี ค่าธรรมเนียมคิดตามอัตรา ณ วันที่ลูกค้าจ่าย ค่าเดินทางนอกสถานที่เป็นของคุณทั้งหมด ยอดคงเหลือนับเงินที่ยังรอเคลียร์ด้วย ยอดถอนได้จริงดูที่หน้ากระเป๋ารายได้
      </p>
    </div>
  );
}
