import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { loadFormCheck } from "@/lib/form-check-data";
import { FormCheckViewer } from "@/components/form-check-viewer";
import { DeleteFormCheck } from "@/components/client/delete-form-check";
import { PageHeader } from "@/components/ui/misc";

export default async function ClientFormCheckDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("client");
  const { id } = await params;
  const { formCheck, videoUrl, comments } = await loadFormCheck(id);

  return (
    <>
      <Link href="/client/form-check" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} /> คลิปทั้งหมด
      </Link>
      <PageHeader
        title={formCheck.exercise_name}
        description={`ส่งเมื่อ ${formatDateTime(formCheck.created_at)}`}
        action={formCheck.status === "pending" ? <DeleteFormCheck id={formCheck.id} /> : null}
      />
      <FormCheckViewer formCheck={formCheck} videoUrl={videoUrl} comments={comments} canReview={false} />
    </>
  );
}
