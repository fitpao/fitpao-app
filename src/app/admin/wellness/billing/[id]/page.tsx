import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { todayISO } from "@/lib/dates";
import { invoiceFull } from "@/lib/wellness-data";
import { PrintButton } from "@/components/billing/print-button";
import { InvoiceSheet } from "@/components/wellness/invoice-sheet";

export const metadata = { title: "ใบแจ้งหนี้ Wellness", robots: { index: false } };

/** one fee invoice for the team (print or save as PDF to send a shop without an account) */
export default async function AdminWellnessInvoice({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const data = await invoiceFull((await params).id);
  if (!data) notFound();
  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/wellness/billing?month=${data.i.period_end.slice(0, 7)}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> วางบิล</Link>
        <PrintButton />
      </div>
      <InvoiceSheet data={data} today={todayISO()} />
    </div>
  );
}
