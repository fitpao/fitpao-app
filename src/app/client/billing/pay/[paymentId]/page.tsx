import { notFound } from "next/navigation";
import { CreditCard, QrCode } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatTHB } from "@/lib/format";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { activeProviderId, mockAllowed } from "@/lib/payments";
import { simulatePayment } from "@/actions/billing";
import { SubmitButton } from "@/components/ui/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { PAYMENT_COLUMNS, type Package, type PaymentRow } from "@/types/db";
import { TransferPay } from "@/components/billing/transfer-pay";

export const metadata = { title: "ชำระเงิน" };

/**
 * หน้าชำระเงินจำลอง — แทนที่หน้าของ Stripe/Omise ระหว่างพัฒนา
 * เมื่อเปลี่ยน PAYMENT_PROVIDER เป็น gateway จริง หน้านี้จะ 404 และลูกค้าถูกพาไปหน้าของ gateway แทน
 */
export default async function PayPage({ params, searchParams }: { params: Promise<{ paymentId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const me = await requireRole("client");
  const { paymentId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) notFound();
  const supabase = await createClient();
  const { data } = await supabase
    .from("payments")
    .select(`${PAYMENT_COLUMNS}, subscription:subscriptions(upgrade_of, current_period_end, package:packages(*))`)
    .eq("id", paymentId)
    .maybeSingle();
  if (!data) notFound();
  const payment = data as unknown as PaymentRow & { subscription: { upgrade_of: string | null; current_period_end: string | null; package: Package } | null };
  const pkg = payment.subscription?.package;
  const upgrade = !!payment.subscription?.upgrade_of;
  const what = upgrade
    ? `อัปเกรดเป็น${pkg?.name ?? "แพ็กนักกีฬา"}${payment.subscription?.current_period_end ? ` ถึง ${formatThaiDate(toLocalISODate(payment.subscription.current_period_end), "short")}` : ""} (ส่วนต่างของวันที่เหลือ)`
    : `แพ็กเกจ ${pkg?.name ?? ""}`;

  // launch mode: bank transfer / PromptPay QR, confirmed by an admin
  if (payment.provider === "transfer") {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="mx-auto w-full max-w-md text-xl font-semibold">ชำระเงิน</h1>
        <TransferPay kind="payment" refId={payment.id} payerId={me.id} amountSatang={payment.amount_satang} title={what} open={payment.status === "pending"} paid={payment.status === "succeeded"} doneHref="/client/billing" doneLabel="กลับหน้าแพ็กเกจ" msg={(await searchParams).msg} />
      </div>
    );
  }
  if (payment.provider !== "mock" || activeProviderId() !== "mock" || !mockAllowed()) notFound();

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5">
      <p className="rounded-md bg-yellow-soft px-4 py-2.5 text-sm">
        โหมดทดสอบ: หน้านี้จำลองหน้าชำระเงินของ gateway ไม่มีการตัดเงินจริง
      </p>

      <section className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-5">
        <p className="text-sm text-muted">ยอดชำระ</p>
        <p className="num text-4xl font-bold">{formatTHB(payment.amount_satang, { decimals: true })}</p>
        <p className="mt-1 text-[15px]">
          {upgrade
            ? `อัปเกรดเป็น${pkg?.name ?? "แพ็กนักกีฬา"}${payment.subscription?.current_period_end ? ` ถึง ${formatThaiDate(toLocalISODate(payment.subscription.current_period_end), "short")}` : ""} (ส่วนต่างของวันที่เหลือ)`
            : `แพ็กเกจ ${pkg?.name ?? ""}`}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2 text-sm" aria-hidden>
          <div className="flex items-center gap-2 rounded-md border border-brand bg-brand-soft px-3 py-2.5 text-brand-ink">
            <QrCode size={18} /> PromptPay
          </div>
          <div className="flex items-center gap-2 rounded-md border border-line px-3 py-2.5 text-muted">
            <CreditCard size={18} /> บัตรเครดิต
          </div>
        </div>

        {payment.status === "pending" ? (
          <div className="mt-5 flex flex-col gap-2">
            <form action={simulatePayment}>
              <input type="hidden" name="payment_id" value={payment.id} />
              <input type="hidden" name="outcome" value="succeeded" />
              <SubmitButton variant="success" size="lg" className="w-full" pendingText="กำลังยืนยัน…">
                จำลองว่าชำระสำเร็จ
              </SubmitButton>
            </form>
            <form action={simulatePayment}>
              <input type="hidden" name="payment_id" value={payment.id} />
              <input type="hidden" name="outcome" value="failed" />
              <SubmitButton variant="ghost" className="w-full" pendingText="…">
                จำลองว่าชำระไม่สำเร็จ
              </SubmitButton>
            </form>
          </div>
        ) : (
          <ButtonLink href="/client/billing" variant="secondary" className="mt-5 w-full">
            รายการนี้ปิดแล้ว กลับหน้าแพ็กเกจ
          </ButtonLink>
        )}
      </section>
    </div>
  );
}
