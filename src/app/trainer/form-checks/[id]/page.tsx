import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { loadFormCheck } from "@/lib/form-check-data";
import { FormCheckViewer } from "@/components/form-check-viewer";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";

export default async function TrainerFormCheckDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("trainer");
  const { id } = await params;
  const { formCheck, client, videoUrl, comments } = await loadFormCheck(id);

  return (
    <>
      <Link href="/trainer/form-checks" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} /> คิวตรวจฟอร์ม
      </Link>
      <PageHeader
        title={formCheck.exercise_name}
        description={`${client?.full_name ?? ""} ส่งเมื่อ ${formatDateTime(formCheck.created_at)}`}
        action={
          client ? (
            <ButtonLink href={`/trainer/clients/${client.id}`} variant="secondary" size="sm">
              ดูโปรไฟล์ลูกค้า
            </ButtonLink>
          ) : null
        }
      />
      <FormCheckViewer formCheck={formCheck} videoUrl={videoUrl} comments={comments} canReview />
    </>
  );
}
