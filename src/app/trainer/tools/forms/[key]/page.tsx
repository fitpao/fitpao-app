import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formOf, FORMS } from "@/lib/tool-forms";
import { loadFormContext } from "@/lib/trainer-tools-data";
import { PrintForm } from "@/components/tools/print-form";
import { PageHeader } from "@/components/ui/misc";
import { inAppForm } from "@/lib/client-forms";
import { AdminNotice } from "@/components/admin/notice";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return { title: formOf(key)?.title ?? "แบบฟอร์ม" };
}

export function generateStaticParams() {
  return FORMS.map((f) => ({ key: f.key }));
}

export default async function ToolFormPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("trainer");
  const { key } = await params;
  const f = formOf(key);
  if (!f) notFound();
  const { base, clients } = await loadFormContext(me);
  const sp = await searchParams;
  const app = inAppForm(f.key);
  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4">
      <div className="no-print flex flex-col gap-3">
        <Link href="/trainer/tools" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> เครื่องมือ</Link>
        <PageHeader title={f.title} description={f.sub} />
        {f.legal && <p className="rounded-[10px] bg-yellow-soft px-4 py-3 text-sm">ร่างตัวอย่างสำหรับเริ่มต้น ควรให้ทนายตรวจก่อนใช้จริง</p>}
      </div>
      <AdminNotice error={sp.error} />
      <PrintForm formKey={f.key} base={base} clients={clients} send={app} />
    </div>
  );
}
