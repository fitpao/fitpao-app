import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { monthKeys, monthLabel } from "@/lib/admin-stats";
import { holdRows, monthMoney, sellerMoney } from "@/lib/money-report";
import { loadMoneyRows, namesOf } from "@/lib/money-data";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { Select } from "@/components/ui/field";
import { PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "รายได้" };
const TABS = [{ key: "", label: "สรุป" }, { key: "trainers", label: "เทรนเนอร์" }, { key: "gyms", label: "ยิม" }];

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3"><p className="text-sm text-muted">{label}</p><p className="num font-display text-2xl font-semibold">{value}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</div>;
}

/** who sold what and who got what, by the month the client paid, with each sale's own fee */
export default async function AdminRevenuePage({ searchParams }: { searchParams: Promise<{ m?: string; tab?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const months = monthKeys(todayISO(), 12);
  const month = months.includes(sp.m ?? "") ? sp.m! : months.at(-1)!;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as string) : "";
  const [rows, { data: payouts }] = await Promise.all([loadMoneyRows(), db.from("payouts").select("status, amount_satang").neq("status", "failed").limit(50000)]);
  const m = monthMoney(rows, month);
  const six = months.slice(months.indexOf(month) - 5 < 0 ? 0 : months.indexOf(month) - 5, months.indexOf(month) + 1).map((k) => monthMoney(rows, k));
  const held = sellerMoney(holdRows(rows), (payouts ?? []) as { status: string; amount_satang: number }[]);
  const names = await namesOf(m.trainers.map((t) => t.trainerId), m.gyms.map((g) => g.gymId));
  const qs = (o: Record<string, string>) => `/admin/revenue?${new URLSearchParams({ ...(month !== months.at(-1) ? { m: month } : {}), ...o })}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="รายได้" description="ใครขายได้เท่าไร ฟิตเป้าได้เท่าไร เทรนเนอร์และยิมได้เท่าไร นับตามเดือนที่ลูกค้าจ่าย ใช้ค่าธรรมเนียม ณ ตอนที่จ่าย" />
      <div className="flex flex-wrap items-end gap-2">
        <form className="flex items-end gap-2">
          {tab && <input type="hidden" name="tab" value={tab} />}
          <label className="flex flex-col gap-1 text-sm font-medium">เดือน<Select name="m" defaultValue={month} className="w-40">{[...months].reverse().map((k) => <option key={k} value={k}>{monthLabel(k)}</option>)}</Select></label>
          <button className={buttonClass("secondary", "md")}>ดู</button>
        </form>
        <a href={`/admin/revenue/export?m=${month}&kind=${tab || "summary"}`} className={buttonClass("secondary", "md", "ml-auto")}><Download size={16} aria-hidden /> CSV สำหรับบัญชี</a>
      </div>
      <nav aria-label="รายได้" className="flex gap-1 overflow-x-auto rounded-[14px] bg-surface-2 p-1">
        {TABS.map((t) => <Link key={t.key} href={qs(t.key ? { tab: t.key } : {})} aria-current={tab === t.key ? "page" : undefined} className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${tab === t.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{t.label}</Link>)}
      </nav>

      {tab === "" && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="ลูกค้าจ่าย" value={formatTHB(m.clientsPaid)} sub={`${m.counts.online + m.counts.packs + m.counts.gymOrders} รายการ · โฆษณา ${m.counts.ads}`} />
            <Tile label="ฟิตเป้าได้" value={formatTHB(m.platform.total)} sub={m.clientsPaid ? `${Math.round((m.platform.total / m.clientsPaid) * 100)}% ของที่ลูกค้าจ่าย` : undefined} />
            <Tile label="เทรนเนอร์ได้" value={formatTHB(m.toTrainers)} sub={`${m.trainers.length} คน`} />
            <Tile label="ยิมได้" value={formatTHB(m.toGyms)} sub={`${m.gyms.length} ยิม`} />
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
            <Panel>
              <PanelHeader title="ฟิตเป้าได้เงินจากไหน" action={<span className="text-xs text-muted">{monthLabel(month)}</span>} />
              <table className="w-full text-[15px]">
                <tbody className="divide-y divide-line">
                  {([
                    ["ค่าธรรมเนียมโค้ชออนไลน์", m.platform.online],
                    ["แพ็กออนไลน์ที่ไม่มีโค้ช", m.platform.house],
                    ["ค่าธรรมเนียมเทรนที่ยิม", m.platform.onsite],
                    ["ค่าธรรมเนียมยิม", m.platform.gym],
                    ["โฆษณา", m.platform.ads],
                    ["ส่วนลดเทศกาลที่ฟิตเป้าออก", m.platform.subsidy ? -m.platform.subsidy : 0],
                  ] as const).map(([l, v]) => <tr key={l}><td className="px-4 py-2">{l}</td><td className={`num px-4 py-2 text-right ${v < 0 ? "text-red" : ""}`}>{v < 0 ? `−${formatTHB(-v)}` : formatTHB(v)}</td></tr>)}
                  <tr className="font-semibold"><td className="px-4 py-2">รวมที่ฟิตเป้าได้</td><td className="num px-4 py-2 text-right">{formatTHB(m.platform.total)}</td></tr>
                </tbody>
              </table>
              {m.codes > 0 && <p className="border-t border-line px-4 py-2 text-sm">เรียกเก็บพาร์ทเนอร์ (โค้ดในแอปที่ใช้แล้ว) <b className="num">{formatTHB(m.codes)}</b> · <Link href="/admin/promo?tab=codes" className="font-medium text-brand-ink">ดูรายพาร์ทเนอร์</Link></p>}
              <p className="border-t border-line px-4 py-2 text-xs text-muted">ก่อน VAT และค่าธรรมเนียม gateway · แพ็กที่คืนครั้งที่ไม่ได้ใช้ หักตามสัดส่วนแล้ว · คืนเงินเต็มไม่นับ</p>
            </Panel>
            <Panel>
              <PanelHeader title="เงินของเทรนเนอร์และยิมที่อยู่ในระบบตอนนี้" />
              <table className="w-full text-[15px]">
                <tbody className="divide-y divide-line">
                  <tr><td className="px-4 py-2">ยังอยู่ในวันรอถอน</td><td className="num px-4 py-2 text-right">{formatTHB(held.pending)}</td></tr>
                  <tr><td className="px-4 py-2">ถอนได้ ยังไม่ขอถอน</td><td className="num px-4 py-2 text-right">{formatTHB(held.available)}</td></tr>
                  <tr><td className="px-4 py-2"><Link href="/admin/payouts" className="text-brand-ink">ขอถอนแล้ว รอโอน</Link></td><td className="num px-4 py-2 text-right">{formatTHB(held.processing)}</td></tr>
                  <tr className="font-semibold"><td className="px-4 py-2">รวมที่ต้องจ่ายผู้ขาย</td><td className="num px-4 py-2 text-right">{formatTHB(held.pending + held.available + held.processing)}</td></tr>
                  <tr><td className="px-4 py-2 text-muted">โอนแล้วทั้งหมด</td><td className="num px-4 py-2 text-right text-muted">{formatTHB(held.paid)}</td></tr>
                </tbody>
              </table>
              <p className="border-t border-line px-4 py-2 text-xs text-muted">ต้องมีเงินในบัญชีบริษัทอย่างน้อยเท่ายอดรวมนี้เสมอ</p>
            </Panel>
          </div>
          <Panel>
            <PanelHeader title="6 เดือน" action={<span className="text-xs text-muted">แท่ง = ลูกค้าจ่าย</span>} />
            <div className="mx-auto w-full max-w-3xl p-4">
              <RevenueChart label="ลูกค้าจ่าย" data={six.map((x) => ({ month: x.month, gross: x.clientsPaid, fee: x.platform.total, coach: x.toTrainers + x.toGyms, count: x.counts.online + x.counts.packs + x.counts.gymOrders }))}
                tip={(d) => `${monthLabel(d.month)} · ลูกค้าจ่าย ${formatTHB(d.gross)} · ฟิตเป้าได้ ${formatTHB(d.fee)} · ผู้ขายได้ ${formatTHB(d.coach)}`} />
            </div>
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[40rem] text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-normal">เดือน</th><th className="px-2 py-2 text-right font-normal">ลูกค้าจ่าย</th><th className="px-2 py-2 text-right font-normal">ฟิตเป้าได้</th><th className="px-2 py-2 text-right font-normal">ออนไลน์</th><th className="px-2 py-2 text-right font-normal">เทรนที่ยิม</th><th className="px-2 py-2 text-right font-normal">ยิม</th><th className="px-2 py-2 text-right font-normal">โฆษณา</th><th className="px-4 py-2 text-right font-normal">ส่วนลดเทศกาล</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {[...six].reverse().map((x) => (
                    <tr key={x.month}>
                      <td className="px-4 py-2"><Link href={qs({ m: x.month })} className="hover:underline">{monthLabel(x.month)}</Link></td>
                      <td className="num px-2 py-2 text-right">{formatTHB(x.clientsPaid)}</td>
                      <td className="num px-2 py-2 text-right font-medium">{formatTHB(x.platform.total)}</td>
                      <td className="num px-2 py-2 text-right">{formatTHB(x.platform.online + x.platform.house)}</td>
                      <td className="num px-2 py-2 text-right">{formatTHB(x.platform.onsite)}</td>
                      <td className="num px-2 py-2 text-right">{formatTHB(x.platform.gym)}</td>
                      <td className="num px-2 py-2 text-right">{formatTHB(x.platform.ads)}</td>
                      <td className="num px-4 py-2 text-right">{x.platform.subsidy ? `−${formatTHB(x.platform.subsidy)}` : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}

      {tab === "trainers" && (
        <Panel>
          <PanelHeader title={`เทรนเนอร์ ${m.trainers.length} คน · ${monthLabel(month)}`} action={<span className="text-xs text-muted">เรียงตามที่เทรนเนอร์ได้</span>} />
          {m.trainers.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มียอดขายเดือนนี้</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-normal">เทรนเนอร์</th><th className="px-2 py-2 text-right font-normal">ออนไลน์</th><th className="px-2 py-2 text-right font-normal">ค่าธรรมเนียม</th><th className="px-2 py-2 text-right font-normal">ที่ยิม (แพ็ก/ครั้ง)</th><th className="px-2 py-2 text-right font-normal">ค่าธรรมเนียม</th><th className="px-2 py-2 text-right font-normal">ค่าเดินทาง</th><th className="px-4 py-2 text-right font-normal">เทรนเนอร์ได้</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {m.trainers.map((t) => (
                    <tr key={t.trainerId}>
                      <td className="px-4 py-2"><Link href={`/admin/users/${t.trainerId}`} className="font-medium hover:underline">{names.trainer.get(t.trainerId) ?? "เทรนเนอร์"}</Link></td>
                      <td className="num px-2 py-2 text-right">{t.online.n ? `${formatTHB(t.online.gross)} (${t.online.n})` : "-"}</td>
                      <td className="num px-2 py-2 text-right">{t.online.n ? formatTHB(t.online.fee) : "-"}</td>
                      <td className="num px-2 py-2 text-right">{t.onsite.n ? `${formatTHB(t.onsite.gross)} (${t.onsite.n}/${t.onsite.sessions})` : "-"}</td>
                      <td className="num px-2 py-2 text-right">{t.onsite.n ? formatTHB(t.onsite.fee) : "-"}</td>
                      <td className="num px-2 py-2 text-right">{t.onsite.travel ? formatTHB(t.onsite.travel) : "-"}</td>
                      <td className="num px-4 py-2 text-right font-semibold">{formatTHB(t.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "gyms" && (
        <Panel>
          <PanelHeader title={`ยิม ${m.gyms.length} ยิม · ${monthLabel(month)}`} />
          {m.gyms.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มียอดขายเดือนนี้</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-normal">ยิม</th><th className="px-2 py-2 text-right font-normal">บัตรรายวัน</th><th className="px-2 py-2 text-right font-normal">สมาชิก</th><th className="px-2 py-2 text-right font-normal">บัตรเทรนเนอร์</th><th className="px-2 py-2 text-right font-normal">PT ของยิม</th><th className="px-2 py-2 text-right font-normal">ค่าเข้ากับเทรนเนอร์</th><th className="px-2 py-2 text-right font-normal">ค่าธรรมเนียม</th><th className="px-4 py-2 text-right font-normal">ยิมได้</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {m.gyms.map((g) => (
                    <tr key={g.gymId}>
                      <td className="px-4 py-2"><Link href={`/admin/gyms/${g.gymId}`} className="font-medium hover:underline">{names.gym.get(g.gymId) ?? "ยิม"}</Link></td>
                      {([g.day, g.member, g.trainer, g.pt] as const).map((x, i) => <td key={i} className="num px-2 py-2 text-right">{x.n ? `${formatTHB(x.gross)} (${x.n})` : "-"}</td>)}
                      <td className="num px-2 py-2 text-right">{g.venue.sessions ? `${formatTHB(g.venue.gross)} (${g.venue.sessions})` : "-"}</td>
                      <td className="num px-2 py-2 text-right">{formatTHB(g.fee)}</td>
                      <td className="num px-4 py-2 text-right font-semibold">{formatTHB(g.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
