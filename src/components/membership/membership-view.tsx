import { Check, Info } from "lucide-react";
import { formatTHB } from "@/lib/format";
import { formatThaiDate } from "@/lib/dates";
import { annualDeal, downgradePreview, launchPrice, PLAN_LABEL, PLAN_LINE, quotaState, type PlanVersion, type Term, type Usage } from "@/lib/trainer-v2";
import { todayISO } from "@/lib/dates";
import type { SaasInvoice, SaasSub } from "@/lib/trainer-v2-data";
import { cancelAtPeriodEnd, startPlanPurchase } from "@/actions/membership";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";

const GB = (mb: number) => (mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`);

function Bar({ label, used, limit, sub }: { label: string; used: number; limit: number | null; sub?: string }) {
  const q = quotaState(used, limit);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium">{label}</span><span className={`num font-semibold ${q.full ? "text-red" : ""}`}>{limit == null ? `${used} · ไม่จำกัดตามแพ็ก` : q.label}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden><div className={`h-full rounded-full ${q.full ? "bg-red" : q.near ? "bg-yellow" : "bg-brand"}`} style={{ width: `${limit == null ? 8 : q.pct}%` }} /></div>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}

/**
 * สมาชิกเทรนเนอร์ (README 6.68): the trainer's plan and usage, the three plans with monthly/yearly prices, invoices.
 * `preview` (the admin's look before approval): buttons are shown disabled and nothing can be bought.
 */
export function MembershipView({ plans, usage, term, subs = [], invoices = [], preview = false, firstTime = true }: { plans: PlanVersion[]; usage: Usage; term: Term; subs?: SaasSub[]; invoices?: SaasInvoice[]; preview?: boolean; firstTime?: boolean }) {
  const today = todayISO();
  const active = subs.find((s) => s.status === "active");
  return (
    <div className="flex flex-col gap-5">
      <section aria-label="แพ็กของคุณ" className="grid gap-4 rounded-[16px] bg-nav p-5 text-on-accent md:grid-cols-[1fr_1.4fr]">
        <div>
          <p className="text-sm opacity-80">แพ็กของคุณ</p>
          <p className="font-display text-[34px] leading-tight font-semibold">{PLAN_LABEL[usage.plan]}</p>
          <p className="text-sm opacity-85">{active?.current_period_end ? `ใช้ได้ถึง ${formatThaiDate(active.current_period_end.slice(0, 10), "full")}${active.cancel_at_period_end ? " · จะไม่ต่ออายุ" : ""}` : usage.plan === "free" ? "ใช้ฟรี ไม่มีวันหมดอายุ" : ""}</p>
          {usage.plan_status !== "approved" && <p className="mt-2 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-xs">ร่างนโยบาย ยังไม่อนุมัติ</p>}
        </div>
        <div className="flex flex-col gap-3 rounded-[12px] bg-surface p-4 text-ink">
          <Bar label="ลูกค้าเทรนออนไลน์ (เชื่อมแอป)" used={usage.connected.used + usage.connected.reserved} limit={usage.connected.limit} sub={usage.connected.reserved ? `รวมคำเชิญที่รอลูกค้ายืนยัน ${usage.connected.reserved} คน (กันที่ไว้ 7 วัน)` : undefined} />
          <Bar label="ลูกค้าเทรนออนไซด์ (สมาชิกของฉัน)" used={usage.roster.used} limit={usage.roster.limit} />
          <p className="text-xs text-muted">ลูกค้าจากแพลตฟอร์มที่มีบริการชำระแล้ว {usage.marketplace} คน ไม่นับในโควตา · พื้นที่เก็บไฟล์เป้าหมาย {GB(usage.storage_mb)}</p>
        </div>
      </section>

      <div className="flex flex-col items-center gap-1 text-center">
        <p className="font-display text-sm tracking-[0.2em] text-brand-ink">START FREE • GROW SMART • SCALE YOUR BUSINESS</p>
        <p className="text-[15px] text-muted">เริ่มต้นฟรี ทำงานอย่างมืออาชีพ ขยายธุรกิจได้ตามขนาดของคุณ</p>
        <nav aria-label="รอบบิล" className="mt-2 flex gap-1 rounded-full bg-surface-2 p-1 text-sm">
          {(["month", "year"] as const).map((t) => <a key={t} href={`?term=${t}`} aria-current={term === t ? "true" : undefined} className={`rounded-full px-4 py-1.5 ${term === t ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}>{t === "month" ? "รายเดือน" : "รายปี (จ่าย 10 เดือน)"}</a>)}
        </nav>
      </div>

      <section aria-label="เปรียบเทียบแพ็ก" className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => {
          const deal = annualDeal(p);
          const mine = p.plan_key === usage.plan;
          const over = mine ? null : downgradePreview(usage, p);
          const sellable = !preview && p.status === "approved" && p.plan_key !== "free";
          const launch = firstTime && !mine ? launchPrice(p, term, today) : null;
          const listed = p.plan_key === "free" ? 0 : term === "year" ? p.annual_satang : p.monthly_satang;
          return (
            <article key={p.id} className={`flex flex-col gap-3 rounded-[16px] border p-5 ${p.plan_key === "coach" ? "border-brand shadow-[0_8px_24px_-12px_var(--brand)]" : "border-line"} bg-surface`}>
              <div className="flex items-center justify-between gap-2"><h2 className="font-display text-2xl font-semibold">{PLAN_LABEL[p.plan_key]}</h2>{p.plan_key === "coach" && <Badge tone="blue">แนะนำ</Badge>}{mine && <Badge tone="green">แพ็กปัจจุบัน</Badge>}</div>
              <p className="text-sm text-muted">{PLAN_LINE[p.plan_key]}</p>
              <p className="num font-display text-[32px] leading-none font-semibold">{p.plan_key === "free" ? "฿0" : formatTHB(launch ?? listed)}<span className="text-base font-normal text-muted">{p.plan_key === "free" ? "" : term === "year" ? (launch ? " ปีแรก" : " /ปี") : " /เดือน"}</span></p>
              {launch != null && <p className="num -mt-1 text-xs text-muted"><s>{formatTHB(listed)}</s> · ปีถัดไป {formatTHB(listed)}{term === "year" ? "/ปี" : "/เดือน"}</p>}
              {launch == null && p.plan_key !== "free" && term === "year" && <p className="num -mt-1 text-xs text-muted">เฉลี่ย {formatTHB(deal.perMonth, { decimals: true })}/เดือน · ประหยัด {formatTHB(deal.saving)}</p>}
              {p.launch_limit != null && term === "year" && p.launch_annual_satang != null && <p className="rounded-[10px] bg-lime-soft px-3 py-2 text-sm"><b>ผู้ก่อตั้ง {p.launch_limit} คนแรก: {formatTHB(p.launch_annual_satang)} ปีแรก</b><span className="num block text-xs text-muted">เหลือ {Math.max(0, p.launch_limit - (p.launch_used ?? 0))} สิทธิ์ · สำหรับการซื้อครั้งแรก</span></p>}
              <ul className="flex flex-col gap-1.5 text-[15px]">
                <li className="flex gap-2"><Check size={18} className="shrink-0 text-green" aria-hidden />เทรนออนไลน์ (เชื่อมแอปเต็มรูปแบบ) {p.connected_limit} คน</li>
                <li className="flex gap-2"><Check size={18} className="shrink-0 text-green" aria-hidden />เทรนออนไซด์ {p.roster_limit == null ? "ไม่จำกัดตามแพ็ก*" : `${p.roster_limit} คน`}</li>
                <li className="flex gap-2"><Check size={18} className="shrink-0 text-green" aria-hidden />e-sign, ใบเสร็จ/ใบกำกับภาษี, สมุดบัญชี</li>
                <li className="flex gap-2"><Check size={18} className="shrink-0 text-green" aria-hidden />ลูกค้าของคุณ GP 0%</li>
                <li className="flex gap-2"><Check size={18} className="shrink-0 text-green" aria-hidden />พื้นที่เก็บไฟล์เป้าหมาย {GB(p.storage_mb)}</li>
              </ul>
              {over && (over.rosterOver > 0 || over.connectedOver > 0) && <p className="rounded-[10px] bg-yellow-soft px-3 py-2 text-xs">ถ้าเปลี่ยนเป็นแพ็กนี้ เกินโควตา: ออนไซด์ {over.rosterOver} · ออนไลน์ {over.connectedOver} คน (เลือกคนที่จะคงไว้ได้ก่อนหมดรอบ ข้อมูลไม่ถูกลบ)</p>}
              <div className="mt-auto">
                {p.plan_key === "free" ? <p className="text-center text-sm text-muted">{mine ? "ใช้อยู่" : "กลับมาใช้ได้เมื่อหมดรอบ"}</p> : (
                  <form action={startPlanPurchase}>
                    <input type="hidden" name="plan" value={p.plan_key} /><input type="hidden" name="term" value={term} />
                    <SubmitButton className="w-full" disabled={!sellable} variant={p.plan_key === "coach" ? "primary" : "secondary"}>{!sellable ? (preview ? "ตัวอย่าง (ยังไม่เปิดขาย)" : "ยังไม่เปิดขาย") : mine ? "ต่ออายุ" : `เลือก ${PLAN_LABEL[p.plan_key]}`}</SubmitButton>
                  </form>
                )}
              </div>
            </article>
          );
        })}
      </section>
      <p className="flex items-start gap-2 text-xs text-muted"><Info size={14} className="mt-0.5 shrink-0" aria-hidden />*ไม่จำกัดจำนวนตามแพ็ก ไม่ใช่ไม่จำกัดพื้นที่หรือการใช้งาน มีนโยบายใช้งานอย่างเป็นธรรม · ราคาผู้ก่อตั้งใช้ปีแรก ปีถัดไปราคาปกติ · ลูกค้าของคุณ GP 0% (ค่ารับชำระเงินของผู้ให้บริการชำระเงิน ถ้ามี โค้ชเป็นผู้จ่าย · โอน/สแกน QR ไม่มีค่าธรรมเนียม) · ลูกค้าที่แพลตฟอร์มหาให้ 10% แพ็กแรก / 5% ต่อแพ็ก · ค่าเทรนกับค่าสมาชิกเป็นคนละรายการ ค่าสมาชิกไม่หักจากกระเป๋ารายได้ · ต่ออายุเอง ไม่ตัดเงินอัตโนมัติ</p>

      {!preview && active && (
        <form action={cancelAtPeriodEnd} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-3 text-sm">
          <input type="hidden" name="on" value={active.cancel_at_period_end ? "0" : "1"} />
          <span className="min-w-0 flex-1">{active.cancel_at_period_end ? "แพ็กจะหยุดเมื่อหมดรอบ แล้วกลับเป็น FREE (ข้อมูลอยู่ครบ)" : "ไม่ต่ออายุ? แพ็กใช้ได้จนหมดรอบที่จ่ายแล้ว"}</span>
          <SubmitButton size="sm" variant="secondary">{active.cancel_at_period_end ? "ใช้ต่อ" : "ไม่ต่ออายุ"}</SubmitButton>
        </form>
      )}
      {!preview && invoices.length > 0 && (
        <Panel>
          <PanelHeader title="ใบแจ้งชำระค่าสมาชิก" />
          <ul className="divide-y divide-line">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1">{i.term === "year" ? "1 ปี" : "1 เดือน"}{i.period_start && i.period_end ? ` · ${formatThaiDate(i.period_start.slice(0, 10), "short")} – ${formatThaiDate(i.period_end.slice(0, 10), "short")}` : ""}</span>
                <span className="num font-semibold">{formatTHB(i.amount_satang)}</span>
                {i.status === "paid" ? <Badge tone="green">ชำระแล้ว</Badge> : i.status === "pending" ? <a href={`/pay/transfer/${i.id}`} className="font-medium text-brand-ink underline-offset-4 hover:underline">ไปชำระ</a> : <Badge tone="neutral">{i.status === "canceled" ? "ยกเลิก" : "คืนเงิน"}</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
