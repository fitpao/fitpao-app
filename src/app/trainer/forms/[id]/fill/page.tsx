import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formById } from "@/lib/paperwork-data";
import { AdminNotice } from "@/components/admin/notice";
import { FormFill } from "@/components/forms/form-fill";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "กรอกกับลูกค้า" };

/** the trainer and the client fill it in together on the trainer's phone (the client signs with a finger) */
export default async function TrainerFillPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("trainer");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const got = await formById(id);
  if (!got || got.form.trainer_id !== me.id) notFound();
  if (got.form.status !== "sent") redirect(`/trainer/forms/${id}`);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href="/trainer/forms" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> แบบฟอร์มที่ส่ง</Link>
      <PageHeader title={got.form.title} description={`กรอกกับ ${got.form.client?.full_name ?? "ลูกค้า"} บนเครื่องนี้ แล้วให้ลูกค้าเซ็น`} />
      <AdminNotice error={sp.error} />
      <FormFill row={got.form} onTrainerDevice trainerSig={got.trainerSig} />
    </div>
  );
}
