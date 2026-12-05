import Link from "next/link";
import { BookOpen, Building2, ChevronRight, Info, MapPin, Smartphone, Dumbbell } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatThaiDate, todayISO, toLocalISODate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { loadRank, RANKS } from "@/lib/rank";
import { payoutsAreMock } from "@/lib/payouts";
import { simulatePayoutPaid } from "@/actions/earnings";
import { BankForm, WithdrawForm } from "@/components/trainer/money-forms";
import { BANK_LABEL } from "@/lib/banks";
import { bankLine } from "@/lib/coach";
import { withdrawProfileRequest } from "@/actions/coach";
import { RankChip } from "@/components/trainer/rank-chip";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { Balance, Payout, TrainerBankAccount } from "@/types/db";
import { getSwitches } from "@/lib/switches";
import { trainerIncome } from "@/lib/wallet-data";
import { byChannel, CHANNEL_LABEL, CHANNELS, lastMonths, monthlySplit, monthOf, type IncomeChannel } from "@/lib/wallet";
import { IncomeChart } from "@/components/trainer/income-chart";
import { Icon3D } from "@/components/brand";
import { bookMonths, yearMonths } from "@/lib/account-book";

export const metadata = { title: "กระเป๋ารายได้" };
const MIN_PAYOUT = 30000;
const DAY = 86_400_000;


const CH_ICON = { online: Smartphone, gym: Dumbbell, mobile: MapPin } as const;
const CH_TONE = { online: "bg-brand-soft text-brand-ink", gym: "bg-series-2/10 text-series-2", mobile: "bg-series-2/10 text-series-2" } as const;

/**
 * กระเป๋ารายได้ (README 6.32): one wallet for online coaching and ที่ยิม/นอกสถานที่: one balance, one withdrawal,
 * and where the money came from, by channel.
 */
export default async function EarningsPage({ searchParams }: { searchParams: Promise<{ ch?: string }> }) {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const sp = await searchParams;
  const ch = (CHANNELS as string[]).includes(sp.ch ?? "") ? (sp.ch as IncomeChannel) : null;
  const [balRes, outRes, bankRes, { rank, feePct, holdDays, terms }, sw] = await Promise.all([
    supabase.rpc("my_balance").single(),
    supabase.from("payouts").select("id, trainer_id, amount_satang, bank_code, account_last4, status, provider_ref, failure_reason, requested_at, paid_at").eq("trainer_id", trainer.id).order("requested_at", { ascending: false }).limit(50),
    supabase.from("trainer_bank_accounts").select("trainer_id, bank_code, account_last4, holder_name, updated_at").eq("trainer_id", trainer.id).maybeSingle(),
    loadRank(supabase, trainer.id),
    getSwitches(),
  ]);
  const income = await trainerIncome(trainer.id, { feePct, holdDays }, 1000);
  // a new account waiting for the admin (withdrawals keep going to the current one until approved)
  const { data: waitingBank } = await supabase.from("coach_profile_requests").select("bank_code, account_last4, holder_name, created_at").eq("kind", "bank").eq("status", "pending").maybeSingle();
  const raw = (balRes.data ?? { available: 0, pending: 0, processing: 0, paid_out: 0 }) as Balance;
  const bal = { available: Number(raw.available), pending: Number(raw.pending), processing: Number(raw.processing), paid_out: Number(raw.paid_out) };
  const payouts = (outRes.data ?? []) as Payout[];
  const bank = bankRes.data as TrainerBankAccount | null;
  const spec = RANKS[rank];
  // where the money came from: this month and all along, by channel (only the channels this trainer uses)
  const today = todayISO();
  const months = lastMonths(today, 6);
  const split = monthlySplit(income, months);
  const thisMonth = byChannel(income.filter((r) => monthOf(r.at) === months.at(-1)));
  const allTime = byChannel(income);
  const used = CHANNELS.filter((c) => c === "online" || allTime[c].count > 0 || (sw.onsite && c === "gym"));
  const totalAll = used.reduce((a, c) => a + allTime[c].net, 0);
  const showOnsite = used.some((c) => c !== "online");
  const rows = ch ? income.filter((r) => r.channel === ch) : income;
  // สมุดบัญชีรายรับ in brief: this month and this year (README 6.67)
  const book = bookMonths(income, payouts, yearMonths(Number(today.slice(0, 4)), today.slice(0, 7)));
  const bookNow = book.rows.at(-1)!;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="กระเป๋ารายได้" description={showOnsite ? "รายได้ทุกช่องทาง (ออนไลน์ ที่ยิม นอกสถานที่) รวมในกระเป๋าเดียว ถอนครั้งเดียว หักค่าธรรมเนียมแล้ว" : "ค่าเทรนที่ลูกค้าจ่ายผ่านแอป หักค่าธรรมเนียมแพลตฟอร์มแล้ว"} action={<RankChip rank={rank} />} />

      <section aria-label="ยอดเงิน" className="relative overflow-hidden rounded-[14px] bg-nav p-5 pr-24 text-on-accent">
        <Icon3D name="wallet" size={88} className="pointer-events-none absolute -right-2 -bottom-3 rotate-[-8deg] opacity-90" />
        <p className="text-sm opacity-80">ถอนได้ตอนนี้</p>
        <p className="num font-display text-[40px] leading-tight font-semibold">{formatTHB(bal.available, { decimals: true })}</p>
        <p className="num mt-1 text-sm opacity-85">
          รอเคลียร์ {formatTHB(bal.pending)}{bal.processing ? ` · กำลังโอน ${formatTHB(bal.processing)}` : ""} · ถอนแล้วทั้งหมด {formatTHB(bal.paid_out)}
        </p>
        <p className="mt-2 text-xs opacity-80">
          ค่าธรรมเนียมตอนนี้ {feePct}% · เงินพร้อมถอนหลังลูกค้าจ่าย {holdDays} วัน ({terms ? "เงื่อนไขพิเศษ" : `ระดับ ${spec.label}`}){" "}
          <Link href="/trainer/rank" className="underline underline-offset-4">ดูวิธีลดค่าธรรมเนียม</Link>
        </p>
      </section>

      <Link href="/trainer/earnings/book" className="group flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4 hover:border-brand/40">
        <span className="flex items-center gap-2 font-semibold"><span className="grid size-9 place-items-center rounded-lg bg-brand-soft text-brand-ink"><BookOpen size={18} aria-hidden /></span>สมุดบัญชีรายรับ<ChevronRight size={18} className="ml-auto text-muted group-hover:text-ink" aria-hidden /></span>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-muted">ลูกค้าจ่าย เดือนนี้</dt><dd className="num font-semibold">{formatTHB(bookNow.gross)}</dd></div>
          <div><dt className="text-muted">ค่าธรรมเนียม เดือนนี้</dt><dd className="num font-semibold">{formatTHB(bookNow.fee)}</dd></div>
          <div><dt className="text-muted">รับสุทธิ เดือนนี้</dt><dd className="num font-semibold text-brand-ink">{formatTHB(bookNow.net)}</dd></div>
          <div><dt className="text-muted">รับสุทธิ ปี {Number(today.slice(0, 4)) + 543}</dt><dd className="num font-semibold">{formatTHB(book.total.net)}</dd></div>
        </dl>
      </Link>

      <Panel>
        <PanelHeader title="รายได้แยกตามช่องทาง" action={<span className="text-xs text-muted">สุทธิ หลังหักค่าธรรมเนียม</span>} />
        <ul className="divide-y divide-line">
          {used.map((c) => {
            const Ic = CH_ICON[c];
            const share = totalAll ? Math.round((allTime[c].net / totalAll) * 100) : 0;
            return (
              <li key={c}>
                <Link href={ch === c ? "/trainer/earnings#in" : `/trainer/earnings?ch=${c}#in`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${CH_TONE[c]}`}><Ic size={18} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{CHANNEL_LABEL[c]}</span>
                    <span className="mt-1 block h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className={`block h-full rounded-full ${c === "online" ? "bg-series-1" : "bg-series-2"}`} style={{ width: `${share}%` }} /></span>
                    <span className="num mt-0.5 block text-xs text-muted">{share}% ของรายได้ทั้งหมด · {allTime[c].count} รายการ</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="num block font-semibold">{formatTHB(thisMonth[c].net)}</span>
                    <span className="num block text-xs text-muted">เดือนนี้ · รวม {formatTHB(allTime[c].net)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line p-4">
          <IncomeChart months={split} showOnsite={showOnsite} />
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
        <Panel>
          <PanelHeader title="ถอนเงิน" action={bank && <span className="text-sm text-muted">{BANK_LABEL[bank.bank_code]} •••• {bank.account_last4}</span>} />
          {bank ? <WithdrawForm available={bal.available} minSatang={MIN_PAYOUT} /> : <p className="p-4 text-sm text-muted">{waitingBank ? "รอแอดมินตรวจบัญชีรับเงิน (ปกติไม่เกิน 1 วันทำการ) แล้วถอนได้ทันที" : "เพิ่มบัญชีรับเงินก่อน เมื่อแอดมินตรวจแล้วถอนได้ทันที"}</p>}
        </Panel>
        <Panel id="bank">
          <PanelHeader title={bank ? "เปลี่ยนบัญชีรับเงิน" : "เพิ่มบัญชีรับเงิน"} />
          {waitingBank && (
            <div className="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-md bg-yellow-soft px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">รอแอดมินอนุมัติ: {bankLine(waitingBank as { bank_code: string; account_last4: string; holder_name: string })}{bank ? " — ระหว่างนี้ถอนเงินเข้าบัญชีเดิม" : ""}</span>
              <form action={withdrawProfileRequest}><input type="hidden" name="kind" value="bank" /><input type="hidden" name="back" value="earnings" /><button type="submit" className="font-medium text-red hover:underline">ยกเลิก</button></form>
            </div>
          )}
          <BankForm userId={trainer.id} current={bank} />
        </Panel>
      </div>


      <div className="grid gap-5 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
        <Panel id="in">
          <PanelHeader title="เงินเข้า" />
          {showOnsite && (
            <nav aria-label="ช่องทาง" className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2.5">
              {[null, ...used].map((c) => (
                <Link key={c ?? "all"} href={c ? `/trainer/earnings?ch=${c}#in` : "/trainer/earnings#in"} aria-current={ch === c ? "true" : undefined}
                  className={`rounded-full border px-3 py-1 text-sm ${ch === c ? "border-brand bg-brand-soft font-semibold text-brand-ink" : "border-line text-muted hover:bg-surface-2"}`}>
                  {c ? CHANNEL_LABEL[c] : "ทั้งหมด"}
                </Link>
              ))}
            </nav>
          )}
          {rows.length === 0 ? (
            <div className="p-4"><EmptyState title="ยังไม่มีเงินเข้า" body="เมื่อลูกค้าซื้อแพ็กเกจออนไลน์หรือแพ็กเทรนที่ยิมผ่านแอป รายได้จะขึ้นที่นี่" /></div>
          ) : (
            <ul className="divide-y divide-line">
              {rows.slice(0, 100).map((p) => {
                const ready = Date.parse(p.availableAt) <= Date.now();
                const Ic = CH_ICON[p.channel];
                return (
                  <li key={p.id} className="flex items-start gap-3 px-4 py-3">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${CH_TONE[p.channel]}`} title={CHANNEL_LABEL[p.channel]}><Ic size={18} aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.client} <span className="font-normal text-muted">· {p.what}</span></p>
                      <p className="num text-xs text-muted">{CHANNEL_LABEL[p.channel]} · {formatDateTime(p.at)}{p.net < 0 ? " · หักให้ยิม (สมัครสมาชิกยิมนี้ไม่เสีย)" : ` · จ่าย ${formatTHB(p.paid)} · ค่าธรรมเนียม ${p.feePct}%`}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`num font-semibold ${p.net < 0 ? "text-red" : ""}`}>{p.net < 0 ? "−" : "+"}{formatTHB(Math.abs(p.net), { decimals: true })}</p>
                      {p.net < 0 ? null : p.held ? <Badge tone="yellow">รอตรวจที่มาลูกค้า</Badge> : ready ? <Badge tone="green">พร้อมถอน</Badge> : <Badge tone="yellow">ถอนได้ {formatThaiDate(toLocalISODate(p.availableAt), "short")}</Badge>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="การถอน" />
          {payouts.length === 0 ? (
            <div className="p-4"><EmptyState title="ยังไม่เคยถอนเงิน" /></div>
          ) : (
            <ul className="divide-y divide-line">
              {payouts.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted"><Building2 size={18} aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">โอนเข้า {BANK_LABEL[x.bank_code] ?? x.bank_code} •••• {x.account_last4}</p>
                    <p className="num text-xs text-muted">ขอถอน {formatDateTime(x.requested_at)}{x.paid_at ? ` · โอนแล้ว ${formatDateTime(x.paid_at)}` : ""}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="num font-semibold">−{formatTHB(x.amount_satang, { decimals: true })}</p>
                    {x.status === "paid" ? <Badge tone="green">โอนแล้ว</Badge> : x.status === "failed" ? <Badge tone="red">ไม่สำเร็จ</Badge> : <Badge tone="yellow">กำลังโอน</Badge>}
                  </div>
                  {x.status === "processing" && payoutsAreMock() && (
                    <form action={simulatePayoutPaid} className="w-full">
                      <input type="hidden" name="payout_id" value={x.id} />
                      <SubmitButton variant="secondary" size="sm" className="w-full">จำลองว่าธนาคารโอนสำเร็จ (โหมดทดสอบ)</SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <p className="flex items-start gap-2 text-xs text-muted">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
        ค่าธรรมเนียมและวันรอเคลียร์ล็อกตามระดับของคุณ ณ วันที่ลูกค้าจ่าย ขึ้นระดับแล้วใช้กับการชำระครั้งถัดไปทันที ทุกช่องทางเข้ากระเป๋าเดียวกันและถอนพร้อมกันได้ (ค่าเดินทางนอกสถานที่เป็นของคุณทั้งหมด)
      </p>
    </div>
  );
}
