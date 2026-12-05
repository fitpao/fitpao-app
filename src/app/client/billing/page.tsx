import { Check } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { packagesForClient } from "@/lib/coach-prices-data";
import { createClient } from "@/lib/supabase/server";
import { formatTHB } from "@/lib/format";
import { formatDateTime, formatThaiDate, toLocalISODate } from "@/lib/dates";
import { SUBSCRIPTION_LABEL } from "@/lib/constants";
import { activeProviderId } from "@/lib/payments";
import { confirmReturnedPayments } from "@/lib/payments/service";
import { AutoRefresh } from "@/components/billing/auto-refresh";
import { getMembership } from "@/lib/subscription";
import { RenewCard } from "@/components/retention/renew-card";
import { UpgradeCard } from "@/components/retention/upgrade-card";
import { paidFor, upgradeOffer } from "@/lib/upgrade";
import { tiersFor } from "@/lib/features";
import { getSwitches } from "@/lib/switches";
import Link from "next/link";
import { choosePackage } from "@/actions/billing";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { PAYMENT_COLUMNS, type Package, type PaymentRow } from "@/types/db";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "แพ็กเกจ" };

const STATUS_MESSAGE: Record<string, { tone: string; text: string }> = {
  success: { tone: "bg-green-soft text-green", text: "ชำระเงินสำเร็จ แพ็กเกจของคุณเริ่มใช้งานแล้ว" },
  upgraded: { tone: "bg-green-soft text-green", text: "อัปเกรดเป็นแพ็กนักกีฬาแล้ว เปิดหน้าสุขภาพนักกีฬาได้เลย" },
  failed: { tone: "bg-red-soft text-red", text: "ชำระเงินไม่สำเร็จ ยังไม่มีการตัดเงิน ลองใหม่อีกครั้งได้" },
  confirming: { tone: "bg-yellow-soft text-ink", text: "ได้รับการชำระเงินแล้ว กำลังรอยืนยันจากระบบชำระเงิน หน้านี้จะอัปเดตเองภายในไม่กี่วินาที" },
  canceled: { tone: "bg-surface-2 text-ink", text: "ยกเลิกการชำระเงินแล้ว" },
  error: { tone: "bg-red-soft text-red", text: "เปิดหน้าชำระเงินไม่ได้ ลองใหม่ หรือแจ้งโค้ช" },
};

const PAYMENT_LABEL: Record<PaymentRow["status"], { label: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
  succeeded: { label: "สำเร็จ", tone: "green" },
  pending: { label: "รอชำระ", tone: "yellow" },
  failed: { label: "ไม่สำเร็จ", tone: "red" },
  refunded: { label: "คืนเงิน", tone: "neutral" },
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const profile = await requireRole("client");
  const { status: rawStatus } = await searchParams;
  // the "upgraded" (athlete) message is ignored while the athlete switch is off
  const switches = await getSwitches();
  const status = rawStatus === "upgraded" && !switches.athlete ? undefined : rawStatus;
  // back from the gateway: confirm with it directly in case its webhook has not arrived yet
  const confirming = status === "success" || status === "upgraded" ? await confirmReturnedPayments(profile.id) : false;
  const supabase = await createClient();

  const [packagesRes, member, paymentsRes, coach] = await Promise.all([
    supabase.from("packages").select("*").eq("is_active", true).order("sort_order"),
    getMembership(supabase, profile.id),
    supabase.from("payments").select(`${PAYMENT_COLUMNS}, subscription:subscriptions(upgrade_of, package:packages(name))`).eq("client_id", profile.id).order("created_at", { ascending: false }).limit(10),
    getMyCoach(profile.id),
  ]);
  // ask the coach for a receipt / tax invoice for a package paid here (README 6.72), filled in from the payment
  const askFor = (pay: { amount_satang: number; subscription: { package: { name: string } | null } | null }) =>
    `/client/forms/request?${new URLSearchParams({ ...(coach ? { trainer: coach.trainer_id } : {}), what: `แพ็กเกจ${pay.subscription?.package?.name ? ` ${pay.subscription.package.name}` : "เทรนออนไลน์"}`, amount: String(pay.amount_satang / 100) })}`;
  const sub = member.current;
  // what this client pays: their coach's approved price where there is one, shown as the only price (README 6.31, 6.33)
  const packages = await packagesForClient(profile.id, (packagesRes.data ?? []) as Package[]);
  const payments = (paymentsRes.data ?? []) as unknown as (PaymentRow & { subscription: { upgrade_of: string | null; package: { name: string } | null } | null })[];
  const msg = confirming ? STATUS_MESSAGE.confirming : status ? STATUS_MESSAGE[status] : null;
  // athlete packages and upgrades only while the athlete switch is on (lib/features.ts)
  const offer = switches.athlete ? upgradeOffer(member, packages, Date.now(), paidFor(payments, sub?.id)) : null;
  const tiers = tiersFor(switches);
  const onStandard = !!sub && sub.package.tier !== "athlete";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แพ็กเกจ" />

      {msg && (
        <p role="status" className={`rounded-md px-4 py-2.5 text-[15px] ${msg.tone}`}>
          {msg.text}
        </p>
      )}
      {confirming && <AutoRefresh />}
      <WaitingTransfers userId={profile.id} kinds={["payment"]} />

      <RenewCard clientId={profile.id} member={member} />

      <Panel className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-sm text-muted">สถานะสมาชิก</p>
          {sub ? (
            <>
              <p className="mt-0.5 flex items-center gap-2 font-display text-xl font-semibold">
                {sub.package.name} <Badge tone="green">{SUBSCRIPTION_LABEL.active}</Badge>
              </p>
              <p className="text-sm text-muted">
                ใช้ได้ถึง {formatThaiDate(toLocalISODate(member.until!), "short")} (เหลือ{" "}
                <span className="num">{member.daysLeft}</span> วัน) ซื้อเพิ่มตอนนี้จะเริ่มต่อจากวันหมดอายุเดิม วันที่เหลือไม่หาย
              </p>
              {member.next && (
                <p className="mt-2 rounded-md bg-green-soft px-3 py-2 text-sm text-green">
                  ต่ออายุแล้ว: {member.next.package.name} เริ่ม {formatThaiDate(toLocalISODate(member.next.current_period_start!), "short")}
                </p>
              )}
            </>
          ) : (
            <p className="mt-0.5 font-display text-xl font-semibold">{member.expired ? "แพ็กเกจหมดแล้ว" : "ยังไม่มีแพ็กเกจ"}</p>
          )}
        </div>
      </Panel>

      {offer && <UpgradeCard offer={offer} renewalQueued={!!member.next} />}

      {tiers.map((tier) => {
        const group = packages.filter((p) => (p.tier ?? "standard") === tier);
        if (!group.length) return null;
        const monthly = group.find((p) => p.duration_months === 1)?.price_satang;
        return (
          <section key={tier} aria-label={tier === "athlete" ? "แพ็กเกจนักกีฬา" : "แพ็กเกจทั่วไป"} className="flex flex-col gap-3">
            <div>
              {tiers.length > 1 && <h2 className="text-lg font-semibold">{tier === "athlete" ? "แพ็กเกจนักกีฬา" : "แพ็กเกจทั่วไป"}</h2>}
              {tier === "athlete" && <p className="text-sm text-muted">เพิ่มหน้าสุขภาพนักกีฬา: ผลเลือด ความดัน บันทึกยาตามใบสั่งแพทย์ และแจ้งเตือนเมื่อค่าเกินเกณฑ์</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {group.map((p) => {
          const perMonth = p.price_satang / p.duration_months;
          const saving = monthly && p.duration_months > 1 ? Math.round((1 - perMonth / monthly) * 100) : 0;
          const featured = p.duration_months === 3 && tier === "standard";
          return (
            <form
              key={p.id}
              action={choosePackage}
              className={`relative flex flex-col rounded-[12px] border bg-surface p-5 ${featured ? "border-accent ring-1 ring-accent" : "border-line"}`}
            >
              {featured && <span className="absolute -top-3 left-5 rounded-full bg-brand-fill px-2.5 py-0.5 text-xs font-semibold text-on-brand">แนะนำ</span>}
              <input type="hidden" name="package_id" value={p.id} />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold">{p.name}</h3>
                {saving > 0 && <Badge tone="green">ประหยัด {saving}%</Badge>}
              </div>
              <p className="num mt-3 text-3xl font-bold">{formatTHB(p.price_satang)}</p>
              <p className="num text-sm text-muted">ตกเดือนละ {formatTHB(perMonth)}</p>
              {p.description && <p className="mt-3 text-sm text-muted">{p.description}</p>}
              <ul className="mt-4 flex flex-1 flex-col gap-2 text-[15px]">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check size={18} className="mt-0.5 shrink-0 text-green" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              <SubmitButton className="mt-5" variant={featured ? "primary" : "secondary"} pendingText="กำลังไปหน้าชำระเงิน…">
                {!sub ? "เลือกแพ็กเกจนี้" : tier === "athlete" && onStandard ? "ซื้อเพิ่ม (เริ่มหลังแพ็กเดิมหมด)" : "ต่ออายุด้วยแพ็กเกจนี้"}
              </SubmitButton>
            </form>
          );
        })}
            </div>
          </section>
        );
      })}
      <p className="text-xs leading-5 text-muted">
        {activeProviderId() === "transfer" ? "ชำระด้วยการโอนเข้าบัญชีหรือสแกน QR แล้วแนบสลิป ทีมงานตรวจแล้วเปิดใช้ให้" : "ชำระผ่านบัตรหรือ PromptPay"}{activeProviderId() === "mock" && " (ตอนนี้เป็นโหมดทดสอบ ไม่มีการตัดเงินจริง)"} ไม่มีการตัดเงินต่ออายุอัตโนมัติ
        การกดเลือกแพ็กเกจถือว่าคุณยอมรับ{" "}
        <Link href="/legal/refund" target="_blank" className="font-medium text-brand-ink underline underline-offset-4">นโยบายยกเลิกและคืนเงิน</Link>{" "}
        (คืนเต็มจำนวนภายใน 7 วันถ้าโค้ชยังไม่ส่งแผนแรก เปลี่ยนโค้ชได้ฟรี)
      </p>

      {payments.length > 0 && (
        <Panel>
          <PanelHeader title="ประวัติการชำระเงิน" />
          <ul className="divide-y divide-line">
            {/* unpaid checkouts older than a day are abandoned: hidden here, but kept pending so a late gateway webhook still activates the package */}
            {/* (a transfer stays listed while it waits: the buyer may pay it days later) */}
            {payments.filter((pay) => pay.status !== "pending" || pay.provider === "transfer" || Date.now() - new Date(pay.created_at).getTime() < 86_400_000).map((pay) => (
              <li key={pay.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[15px]">
                <span className="text-muted">{formatDateTime(pay.created_at)}</span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {pay.subscription?.upgrade_of ? `อัปเกรดเป็น${pay.subscription.package?.name ?? "แพ็กนักกีฬา"}` : pay.subscription?.package?.name ?? ""}
                </span>
                <span className="num font-medium">{formatTHB(pay.amount_satang)}</span>
                {pay.status === "pending" && pay.provider === "mock" ? (
                  <Link href={`/client/billing/pay/${pay.id}`} className="text-sm font-medium text-brand-ink">ชำระต่อ</Link>
                ) : pay.status === "pending" && pay.provider === "transfer" ? (
                  <Link href={`/pay/transfer/${pay.id}`} className="text-sm font-medium text-brand-ink">โอนเงิน/แนบสลิป</Link>
                ) : (
                  <Badge tone={PAYMENT_LABEL[pay.status].tone}>{PAYMENT_LABEL[pay.status].label}</Badge>
                )}
                {pay.receipt_no && (
                  <Link href={`/receipt/${pay.id}`} className="text-sm font-medium text-brand-ink underline-offset-4 hover:underline">ใบเสร็จ</Link>
                )}
                {pay.status === "succeeded" && coach && (
                  <Link href={askFor(pay)} className="text-sm font-medium text-brand-ink underline-offset-4 hover:underline">ขอใบกำกับภาษี</Link>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
