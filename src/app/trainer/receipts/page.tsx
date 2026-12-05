import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { receiptsOf } from "@/lib/paperwork-data";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { DOC_TITLE } from "@/lib/trainer-receipt";
import { AdminNotice } from "@/components/admin/notice";
import { RequestList } from "@/components/receipts/request-list";
import { buttonClass } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Panel } from "@/components/ui/misc";

export const metadata = { title: "ใบเสร็จ/ใบกำกับภาษี" };

/** the trainer's own receipts to clients, newest first (README 6.67) */
export default async function TrainerReceiptsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const rows = await receiptsOf({ trainer: me.id });
  const issued = (rows ?? []).filter((r) => r.status === "issued");
  return (
    <div className="flex flex-col gap-5">
      <Link href="/trainer/tools" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> เครื่องมือ</Link>
      <PageHeader title="ใบเสร็จ/ใบกำกับภาษี" description="ออกเอกสารในนามคุณให้ลูกค้า เลขที่เรียงอัตโนมัติแยกตามปี ลูกค้าที่เลือกจากรายชื่อจะเห็นในแอป" action={<Link href="/trainer/receipts/new" className={buttonClass("primary", "sm")}><Plus size={16} aria-hidden /> ออกใบใหม่</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <RequestList trainerId={me.id} />
      {rows === null && <p className="rounded-[10px] bg-yellow-soft px-4 py-3 text-sm">ยังใช้ไม่ได้: แอดมินต้องรันไฟล์ SQL 20261219000000_trainer_paperwork.sql ก่อน</p>}
      {rows && rows.length > 0 && <p className="num text-sm text-muted">ออกแล้ว {issued.length} ใบ · รวม {formatTHB(issued.reduce((a, r) => a + r.total_satang, 0), { decimals: true })} <Link href="/trainer/receipts/settings" className="ml-2 font-medium text-brand-ink">ข้อมูลผู้ออก</Link></p>}
      <Panel>
        {!rows?.length ? <div className="p-4"><EmptyState title="ยังไม่ได้ออกใบเสร็จ" action={<Link href="/trainer/receipts/new" className={buttonClass("secondary", "sm")}>ออกใบแรก</Link>} /></div> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/receipts/trainer/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium"><span className="num">{r.doc_no}</span> <span className="font-normal text-muted">· {r.buyer_name}</span></p>
                    <p className="num text-xs text-muted">{DOC_TITLE[r.doc_type]} · {formatThaiDate(r.issued_on, "short")}</p>
                  </div>
                  <span className={`num shrink-0 font-semibold ${r.status === "void" ? "text-muted line-through" : ""}`}>{formatTHB(r.total_satang, { decimals: true })}</span>
                  {r.status === "void" && <Badge tone="red">ยกเลิก</Badge>}
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
