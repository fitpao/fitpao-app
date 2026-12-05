import Link from "next/link";
import { ChevronLeft, ChevronRight, PenLine } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formsOf } from "@/lib/paperwork-data";
import { answeredShare, inAppForm } from "@/lib/client-forms";
import { formatDateTime } from "@/lib/dates";
import { cancelClientForm } from "@/actions/paperwork";
import { AdminNotice } from "@/components/admin/notice";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { buttonClass } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "แบบฟอร์มที่ส่งให้ลูกค้า" };

/** forms sent to clients (README 6.67): waiting, done (with or without a signature), canceled */
export default async function TrainerFormsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const rows = await formsOf({ trainer: me.id });
  const open = (rows ?? []).filter((r) => r.status === "sent");
  const done = (rows ?? []).filter((r) => r.status !== "sent");
  return (
    <div className="flex flex-col gap-5">
      <Link href="/trainer/tools" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> เครื่องมือ</Link>
      <PageHeader title="แบบฟอร์มที่ส่งให้ลูกค้า" description="ส่งแบบฟอร์มจากหน้าเครื่องมือ ลูกค้ากรอกและลงชื่อในแอป หรือกรอกด้วยกันบนเครื่องของคุณ" action={<Link href="/trainer/tools" className={buttonClass("primary", "sm")}>ส่งแบบฟอร์ม</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {rows === null && <p className="rounded-[10px] bg-yellow-soft px-4 py-3 text-sm">ยังใช้ไม่ได้: แอดมินต้องรันไฟล์ SQL 20261219000000_trainer_paperwork.sql ก่อน</p>}
      <Panel>
        <PanelHeader title={`รอลูกค้ากรอก (${open.length})`} />
        {open.length === 0 ? <div className="p-4"><EmptyState title="ไม่มีแบบฟอร์มที่รอ" /></div> : (
          <ul className="divide-y divide-line">
            {open.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.client?.full_name ?? "ลูกค้า"} <span className="font-normal text-muted">· {r.title}</span></p>
                  <p className="num text-xs text-muted">ส่ง {formatDateTime(r.sent_at)}{r.need_sign ? " · ขอให้ลงชื่อ" : ""}</p>
                </div>
                <Link href={`/trainer/forms/${r.id}/fill`} className={buttonClass("secondary", "sm")}><PenLine size={16} aria-hidden /> กรอกกับลูกค้า</Link>
                <form action={cancelClientForm}><input type="hidden" name="form_id" value={r.id} /><ConfirmButton message="ยกเลิกแบบฟอร์มนี้? ลูกค้าจะกรอกไม่ได้แล้ว" className={buttonClass("ghost", "sm", "text-muted")}>ยกเลิก</ConfirmButton></form>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel>
        <PanelHeader title="กรอกแล้ว" />
        {done.length === 0 ? <div className="p-4"><EmptyState title="ยังไม่มี" /></div> : (
          <ul className="divide-y divide-line">
            {done.map((r) => {
              const f = inAppForm(r.form_key);
              return (
                <li key={r.id}>
                  <Link href={`/trainer/forms/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.client?.full_name ?? "ลูกค้า"} <span className="font-normal text-muted">· {r.title}</span></p>
                      <p className="num text-xs text-muted">{r.status === "done" ? `กรอกแล้ว ${r.done_at ? formatDateTime(r.done_at) : ""}${f ? ` · ตอบ ${answeredShare(f, r.answers)}%` : ""}${r.filled_on === "trainer" ? " · บนเครื่องคุณ" : ""}` : "ยกเลิกแล้ว"}</p>
                    </div>
                    {r.status === "done" ? <Badge tone="green">ส่งแล้ว</Badge> : <Badge tone="neutral">ยกเลิก</Badge>}
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
