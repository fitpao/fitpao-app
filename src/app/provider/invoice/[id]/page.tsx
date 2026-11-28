import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { invoiceFull } from "@/lib/wellness-data";
import { PrintButton } from "@/components/billing/print-button";
import { InvoiceSheet } from "@/components/wellness/invoice-sheet";

export const metadata = { title: "ใบแจ้งหนี้", robots: { index: false } };

/** the shop's own fee invoice (the layout checked the account runs a shop; this checks it's this shop's) */
export default async function ProviderInvoice({ params }: { params: Promise<{ id: string }> }) {
  const me = (await getCurrentProfile())!;
  const data = await invoiceFull((await params).id);
  if (!data || data.provider?.owner_id !== me.id) notFound();
  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/provider/history" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ประวัติและค่าธรรมเนียม</Link>
        <PrintButton />
      </div>
      <InvoiceSheet data={data} today={todayISO()} />
    </div>
  );
}
