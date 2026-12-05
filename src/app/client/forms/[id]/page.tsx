import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formById } from "@/lib/paperwork-data";
import { inAppForm } from "@/lib/client-forms";
import { formatDateTime } from "@/lib/dates";
import { AdminNotice } from "@/components/admin/notice";
import { FormFields } from "@/components/forms/form-fields";
import { ctxOf, FormFill } from "@/components/forms/form-fill";
import { SignatureView } from "@/components/sign/signature-view";
import { PdfButton } from "@/components/ui/pdf-button";
import { Badge, PageHeader } from "@/components/ui/misc";

export const metadata = { title: "แบบฟอร์มจากเทรนเนอร์" };

export default async function ClientFormPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("client");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const got = await formById(id);
  if (!got || got.form.client_id !== me.id) notFound();
  const { form: r, sig, trainerSig } = got;
  const f = inAppForm(r.form_key);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href="/client/forms" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> เอกสารจากเทรนเนอร์</Link>
      <PageHeader title={r.title} description={`จาก ${r.trainer?.full_name ?? "เทรนเนอร์"} · ส่งมา ${formatDateTime(r.sent_at)}`} />
      <AdminNotice error={sp.error} />
      {r.status === "sent" ? <FormFill row={r} trainerSig={trainerSig} /> : (
        <>
          <div className="flex flex-wrap items-center gap-2">{r.status === "done" ? <Badge tone="green">ส่งแล้ว {r.done_at ? formatDateTime(r.done_at) : ""}</Badge> : <Badge tone="neutral">เทรนเนอร์ยกเลิกแล้ว</Badge>}{r.status === "done" && <span className="ml-auto"><PdfButton target={`form-${r.id}`} filename={`${r.title}.pdf`} variant="primary" /></span>}</div>
          {r.status === "done" && (
            <div id={`form-${r.id}`} className="flex flex-col gap-4 bg-bg">
              {f && <div className="rounded-[14px] border border-line bg-surface p-4 md:p-5"><p className="mb-3 text-lg font-semibold">{r.title}</p><FormFields form={f} answers={r.answers} ctx={ctxOf(r)} view /></div>}
              {(sig || trainerSig) && <div className="flex flex-wrap gap-6 rounded-[14px] border border-line bg-surface p-4">{sig && <SignatureView sig={sig} role="ลูกค้า" />}{trainerSig && <SignatureView sig={trainerSig} role="ผู้ฝึกสอน" />}</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
