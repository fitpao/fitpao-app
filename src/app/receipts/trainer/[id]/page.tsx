import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatTHB } from "@/lib/format";
import { bahtText, DOC_TITLE, lineTotal, PAID_BY } from "@/lib/trainer-receipt";
import type { ReceiptRow } from "@/lib/paperwork-data";
import { voidReceipt } from "@/actions/paperwork";
import { AdminNotice } from "@/components/admin/notice";
import { PrintButton } from "@/components/billing/print-button";
import { PdfButton } from "@/components/ui/pdf-button";
import { SIG_H, SIG_W } from "@/lib/signature";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "ใบเสร็จจากเทรนเนอร์", robots: { index: false } };
const thDate = (d: string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${d}T12:00:00+07:00`));
const fmtTax = (t: string) => `${t[0]}-${t.slice(1, 5)}-${t.slice(5, 10)}-${t.slice(10, 12)}-${t[12]}`;

/**
 * A trainer's receipt / tax invoice (README 6.67), issued in the trainer's own name (not ฟิตเป้า's). The trainer and the
 * client it was made out to read it (row-level security), an admin too; print or save as PDF.
 */
export default async function TrainerReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data } = await (await createClient()).from("trainer_receipts").select("*").eq("id", id).maybeSingle();
  const r = data as ReceiptRow | null;
  if (!r) notFound();
  const mine = r.trainer_id === me.id;
  const s = r.seller;
  const back = mine ? "/trainer/receipts" : me.role === "client" ? "/client/forms" : "/admin";
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={16} aria-hidden /> กลับ</Link>
        <div className="flex gap-2"><PdfButton target={`doc-${r.id}`} filename={`${r.doc_no}.pdf`} variant="primary" /><PrintButton /></div>
      </div>
      <div className="print:hidden"><AdminNotice ok={sp.ok} error={sp.error} /></div>
      <article id={`doc-${r.id}`} className="relative rounded-[12px] border border-line bg-surface p-6 text-[15px] print:border-0 print:p-0 md:p-8">
        {r.status === "void" && <span className="absolute top-6 right-6 rotate-[-8deg] rounded-md border-2 border-red px-3 py-1 text-lg font-bold text-red">ยกเลิก</span>}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
          <div className="max-w-sm">
            <p className="text-lg font-semibold">{s.name}</p>
            <p className="text-sm whitespace-pre-line text-muted">{s.address}</p>
            {s.tax_id && <p className="num text-sm text-muted">เลขประจำตัวผู้เสียภาษี {fmtTax(s.tax_id)}{s.branch ? ` · ${s.branch}` : ""}</p>}
            {s.phone && <p className="num text-sm text-muted">โทร {s.phone}</p>}
          </div>
          <div className="sm:text-right">
            <h1 className="text-xl font-semibold">{DOC_TITLE[r.doc_type]}</h1>
            {r.doc_type === "tax_invoice" && <p className="text-sm text-muted">(ต้นฉบับ)</p>}
            <p className="mt-1 text-sm">เลขที่ <span className="num font-medium">{r.doc_no}</span></p>
            <p className="text-sm">วันที่ {thDate(r.issued_on)}</p>
          </div>
        </header>
        <section className="border-b border-line py-4">
          <p className="text-sm text-muted">{r.doc_type === "tax_invoice" ? "ผู้ซื้อ" : "ได้รับเงินจาก"}</p>
          <p className="font-medium">{r.buyer_name}</p>
          {r.buyer_address && <p className="text-sm whitespace-pre-line">{r.buyer_address}</p>}
          {r.buyer_tax_id && <p className="num text-sm">เลขประจำตัวผู้เสียภาษี {fmtTax(r.buyer_tax_id)}{r.buyer_branch ? ` · ${r.buyer_branch}` : ""}</p>}
        </section>
        <table className="mt-2 w-full">
          <thead className="border-b border-line text-left text-sm text-muted">
            <tr><th className="py-2 font-medium">รายการ</th><th className="w-16 py-2 text-right font-medium">จำนวน</th><th className="w-28 py-2 text-right font-medium">ราคาต่อหน่วย</th><th className="w-28 py-2 text-right font-medium">จำนวนเงิน</th></tr>
          </thead>
          <tbody>
            {r.items.map((i, n) => (
              <tr key={n} className="border-b border-line/60 align-top">
                <td className="py-2.5">{i.desc}</td><td className="num py-2.5 text-right">{i.qty}</td><td className="num py-2.5 text-right">{formatTHB(i.unit_satang, { decimals: true })}</td><td className="num py-2.5 text-right">{formatTHB(lineTotal(i), { decimals: true })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {r.vat_bps > 0 && (
              <>
                <tr><td colSpan={3} className="pt-3 text-right text-muted">มูลค่าสินค้า/บริการ (ก่อนภาษี)</td><td className="num pt-3 text-right">{formatTHB(r.subtotal_satang, { decimals: true })}</td></tr>
                <tr><td colSpan={3} className="text-right text-muted">ภาษีมูลค่าเพิ่ม 7%</td><td className="num text-right">{formatTHB(r.vat_satang, { decimals: true })}</td></tr>
              </>
            )}
            <tr className="font-semibold"><td colSpan={3} className="pt-3 text-right">รวมทั้งสิ้น</td><td className="num pt-3 text-right text-lg">{formatTHB(r.total_satang, { decimals: true })}</td></tr>
            <tr><td colSpan={4} className="pt-1 text-right text-sm text-muted">({bahtText(r.total_satang)})</td></tr>
          </tfoot>
        </table>
        <footer className="mt-8 grid gap-6 border-t border-line pt-4 text-sm sm:grid-cols-2">
          <div className="text-muted">
            <p>ชำระโดย {PAID_BY[r.paid_by] ?? r.paid_by}</p>
            {r.note && <p>หมายเหตุ: {r.note}</p>}
            {r.status === "void" && <p className="text-red">ยกเลิกแล้ว: {r.void_reason}</p>}
            <p className="mt-2">เอกสารนี้ออกโดย {s.name} ผ่านระบบฟิตเป้า</p>
          </div>
          <div className="flex flex-col items-center justify-end gap-1 sm:items-end">
            {/^([ML]\d{1,3} \d{1,3})+$/.test(String(r.seller_sign ?? ""))
              ? <svg viewBox={`0 0 ${SIG_W} ${SIG_H}`} className="h-14 w-48 border-b border-dotted border-ink/50 text-ink" role="img" aria-label="ลายเซ็นผู้รับเงิน"><path d={String(r.seller_sign)} fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" /></svg>
              : <span className="h-10 w-48 border-b border-dotted border-ink/50" />}
            <span>ผู้รับเงิน ({s.name})</span>
          </div>
        </footer>
      </article>
      {mine && r.status === "issued" && (
        <form action={voidReceipt} className="flex flex-wrap items-end gap-2 rounded-[12px] border border-line bg-surface p-3 print:hidden">
          <input type="hidden" name="receipt_id" value={r.id} />
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">ออกผิด? ยกเลิกใบนี้ (เหตุผล)<Input name="reason" required maxLength={200} placeholder="เช่น ชื่อผู้ซื้อผิด" /></label>
          <ConfirmButton message="ยกเลิกเอกสารนี้? ยกเลิกแล้วกลับคืนไม่ได้ ใบจะยังอยู่พร้อมตรายกเลิก" className={buttonClass("secondary", "md", "text-red")}>ยกเลิกเอกสาร</ConfirmButton>
        </form>
      )}
    </main>
  );
}
