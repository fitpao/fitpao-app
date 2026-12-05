import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, PenLine } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formById } from "@/lib/paperwork-data";
import { inAppForm } from "@/lib/client-forms";
import { formatDateTime } from "@/lib/dates";
import { AdminNotice } from "@/components/admin/notice";
import { FormFields } from "@/components/forms/form-fields";
import { ctxOf } from "@/components/forms/form-fill";
import { SignatureView } from "@/components/sign/signature-view";
import { PrintButton } from "@/components/billing/print-button";
import { PdfButton } from "@/components/ui/pdf-button";
import { buttonClass } from "@/components/ui/button";
import { Badge, PageHeader } from "@/components/ui/misc";

export const metadata = { title: "แบบฟอร์มของลูกค้า" };

/** what the client answered, and their signature; print or save as PDF */
export default async function TrainerFormView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const got = await formById(id);
  if (!got || got.form.trainer_id !== me.id) notFound();
  const { form: r, sig, trainerSig } = got;
  const f = inAppForm(r.form_key);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/trainer/forms" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> แบบฟอร์มที่ส่ง</Link>
        {r.status === "done" && <div className="flex gap-2"><PdfButton target={`form-${r.id}`} filename={`${r.title} - ${r.client?.full_name ?? "ลูกค้า"}.pdf`} variant="primary" /><PrintButton /></div>}
      </div>
      <PageHeader title={r.title} description={`${r.client?.full_name ?? "ลูกค้า"} · ส่ง ${formatDateTime(r.sent_at)}${r.done_at ? ` · กรอกแล้ว ${formatDateTime(r.done_at)}${r.filled_on === "trainer" ? " (บนเครื่องของคุณ)" : ""}` : ""}`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {r.status === "sent" && (
        <div className="flex flex-wrap items-center gap-3 rounded-[12px] bg-surface-2 px-4 py-3 text-[15px]">
          <Badge tone="yellow">รอลูกค้ากรอก</Badge>
          <span className="min-w-0 flex-1 text-muted">อยู่กับลูกค้าตอนนี้? กรอกด้วยกันบนเครื่องนี้ได้</span>
          <Link href={`/trainer/forms/${r.id}/fill`} className={buttonClass("secondary", "sm")}><PenLine size={16} aria-hidden /> กรอกกับลูกค้า</Link>
        </div>
      )}
      {r.status === "canceled" && <p><Badge tone="neutral">ยกเลิกแล้ว</Badge></p>}
      {r.status === "done" && (
        <div id={`form-${r.id}`} className="flex flex-col gap-4 bg-bg">
          {f && <div className="rounded-[14px] border border-line bg-surface p-4 md:p-5 print:border-0 print:p-0"><p className="mb-3 text-lg font-semibold">{r.title} · {r.client?.full_name ?? "ลูกค้า"}</p><FormFields form={f} answers={r.answers} ctx={ctxOf(r)} view /></div>}
          <div className="flex flex-wrap gap-6 rounded-[14px] border border-line bg-surface p-4">{sig ? <SignatureView sig={sig} role="ลูกค้า" /> : <p className="text-sm text-muted">ลูกค้าไม่ได้ลงชื่อ</p>}{trainerSig && <SignatureView sig={trainerSig} role="ผู้ฝึกสอน" />}</div>
        </div>
      )}
    </div>
  );
}
