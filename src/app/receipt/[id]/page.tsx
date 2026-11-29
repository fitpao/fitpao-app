import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { business, vatIncluded } from "@/lib/business";
import { formatTHB } from "@/lib/format";
import { Logo } from "@/components/brand";
import { PrintButton } from "@/components/billing/print-button";

export const metadata = { title: "ใบเสร็จรับเงิน", robots: { index: false } };

const thDate = (iso: string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

interface Row {
  id: string; client_id: string; amount_satang: number; status: string; paid_at: string | null; receipt_no: string | null; receipt_name: string | null; provider: string;
  subscription: { upgrade_of: string | null; current_period_start: string | null; current_period_end: string | null; package: { name: string; duration_months: number } | null } | null;
}

/**
 * Receipt for one successful payment. The client reads their own (row-level security); an admin can open any.
 * VAT_REGISTERED=true turns it into ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ with the VAT shown (prices include VAT).
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = profile.role === "admin" ? createAdminClient() : await createClient();
  const { data } = await db
    .from("payments")
    .select("id, client_id, amount_satang, status, paid_at, receipt_no, receipt_name, provider, subscription:subscriptions(upgrade_of, current_period_start, current_period_end, package:packages(name, duration_months))")
    .eq("id", id)
    .maybeSingle();
  const pay = data as unknown as Row | null;
  if (!pay || (profile.role !== "admin" && pay.client_id !== profile.id)) notFound();
  if (!pay.receipt_no || !pay.paid_at || !["succeeded", "refunded"].includes(pay.status)) notFound();

  const b = business();
  const sub = pay.subscription;
  const item = sub?.upgrade_of ? `อัปเกรดเป็น${sub.package?.name ?? "แพ็กนักกีฬา"}` : `ค่าบริการโค้ชออนไลน์ ${sub?.package?.name ?? ""}`;
  const vat = b.vatRegistered ? vatIncluded(pay.amount_satang) : 0;
  const title = b.vatRegistered ? "ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ" : "ใบเสร็จรับเงิน";
  const back = profile.role === "admin" ? `/admin/users/${pay.client_id}` : "/client/billing";

  return (
    <main className="mx-auto max-w-2xl px-4 py-6 print:max-w-none print:p-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={16} aria-hidden /> กลับ</Link>
        <PrintButton />
      </div>
      <article className="relative rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6 print:border-0 print:p-0 md:p-8">
        {pay.status === "refunded" && (
          <span className="absolute top-6 right-6 rotate-[-8deg] rounded-md border-2 border-red px-3 py-1 text-lg font-bold text-red">คืนเงินแล้ว</span>
        )}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
          <div>
            <Logo height={30} />
            <p className="mt-3 font-semibold">{b.name}</p>
            <p className="max-w-xs text-sm text-muted">{b.address}</p>
            {b.taxId && <p className="text-sm text-muted">เลขประจำตัวผู้เสียภาษี {b.taxId}</p>}
            <p className="text-sm text-muted">{b.email}{b.phone ? ` · ${b.phone}` : ""}</p>
          </div>
          <div className="sm:text-right">
            <h1 className="text-xl font-semibold">{title}</h1>
            <p className="mt-1 text-sm">เลขที่ <span className="num font-medium">{pay.receipt_no}</span></p>
            <p className="text-sm">วันที่ {thDate(pay.paid_at)}</p>
          </div>
        </header>

        <section className="py-5 text-[15px]">
          <p className="text-sm text-muted">ได้รับเงินจาก</p>
          <p className="font-medium">{pay.receipt_name || "ลูกค้าฟิตเป้า"}</p>
        </section>

        <table className="w-full text-[15px]">
          <thead className="border-y border-line text-left text-sm text-muted">
            <tr><th className="py-2 font-medium">รายการ</th><th className="py-2 text-right font-medium whitespace-nowrap">จำนวนเงิน</th></tr>
          </thead>
          <tbody>
            <tr className="align-top">
              <td className="py-3">
                {item}
                {sub?.current_period_start && sub.current_period_end && (
                  <span className="block text-sm text-muted">ระยะเวลา {thDate(sub.current_period_start)} – {thDate(sub.current_period_end)}</span>
                )}
              </td>
              <td className="num py-3 text-right">{formatTHB(pay.amount_satang)}</td>
            </tr>
          </tbody>
          <tfoot className="border-t border-line text-[15px]">
            {b.vatRegistered && (
              <>
                <tr><td className="pt-3 text-muted">มูลค่าก่อนภาษี</td><td className="num pt-3 text-right">{formatTHB(pay.amount_satang - vat)}</td></tr>
                <tr><td className="text-muted">ภาษีมูลค่าเพิ่ม 7%</td><td className="num text-right">{formatTHB(vat)}</td></tr>
              </>
            )}
            <tr className="font-semibold"><td className="pt-3">รวมทั้งสิ้น{b.vatRegistered ? " (รวมภาษีมูลค่าเพิ่ม)" : ""}</td><td className="num pt-3 text-right text-lg">{formatTHB(pay.amount_satang)}</td></tr>
          </tfoot>
        </table>

        <footer className="mt-8 border-t border-line pt-4 text-sm text-muted">
          <p>ชำระทางออนไลน์ผ่าน{pay.provider === "beam" ? " Beam Checkout (บัตร/พร้อมเพย์)" : pay.provider === "transfer" ? "การโอนเข้าบัญชีบริษัท / พร้อมเพย์ (ตรวจยอดโดยผู้ดูแลระบบ)" : pay.provider === "mock" ? "ระบบทดสอบ (ไม่มีการตัดเงินจริง)" : `ผู้ให้บริการรับชำระเงิน (${pay.provider})`}</p>
          <p>เอกสารนี้ออกโดยระบบอิเล็กทรอนิกส์ {b.vatRegistered ? "ต้องการใบกำกับภาษีเต็มรูป แจ้งชื่อ ที่อยู่ และเลขผู้เสียภาษีได้ที่ " + b.email : ""}</p>
        </footer>
      </article>
    </main>
  );
}
