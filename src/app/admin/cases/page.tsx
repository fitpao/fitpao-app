import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { CATEGORY, OUTCOME, type CaseCategory, type CaseOutcome } from "@/lib/cases";
import { Badge, PageHeader, Panel } from "@/components/ui/misc";

export const metadata = { title: "แฟ้มคดี" };
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;

/** complaints and problems about trainers, each with its timeline and outcome */
export default async function CasesPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const closed = sp.s === "closed";
  const { data } = await db.from("trainer_cases").select("id, category, summary, status, outcome, opened_at, closed_at, trainer:profiles!trainer_cases_trainer_id_fkey(id, full_name, suspended_at)")
    .eq("status", closed ? "closed" : "open").order(closed ? "closed_at" : "opened_at", { ascending: !closed }).limit(100);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แฟ้มคดี" description="เรื่องร้องเรียนและปัญหาของเทรนเนอร์ บันทึกตามลำดับเวลา แก้หรือลบไม่ได้ การระงับเทรนเนอร์ทุกครั้งเข้าแฟ้มอัตโนมัติ เปิดแฟ้มใหม่ได้จากหน้าผู้ใช้ของเทรนเนอร์" />
      <nav aria-label="สถานะ" className="flex gap-1 rounded-[14px] bg-surface-2 p-1">
        {[["", "เปิดอยู่"], ["closed", "ปิดแล้ว"]].map(([k, l]) => <Link key={k} href={k ? `/admin/cases?s=${k}` : "/admin/cases"} aria-current={(closed ? "closed" : "") === k ? "page" : undefined} className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm ${(closed ? "closed" : "") === k ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{l}</Link>)}
      </nav>
      <Panel>
        {(data ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">{closed ? "ยังไม่มีแฟ้มที่ปิด" : "ไม่มีแฟ้มที่เปิดอยู่"}</p> : (
          <ul className="divide-y divide-line">
            {(data ?? []).map((c) => {
              const t = one(c.trainer as unknown as { id: string; full_name: string; suspended_at: string | null } | null);
              return (
                <li key={c.id}>
                  <Link href={`/admin/cases/${c.id}`} className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-2">
                    <span className="flex flex-wrap items-center gap-2 text-[15px] font-medium">{t?.full_name || "เทรนเนอร์"}<Badge>{CATEGORY[c.category as CaseCategory]}</Badge>{t?.suspended_at && <Badge tone="red">ถูกระงับ</Badge>}{c.outcome && <Badge tone="neutral">{OUTCOME[c.outcome as CaseOutcome]}</Badge>}</span>
                    <span className="line-clamp-2 text-sm">{c.summary}</span>
                    <span className="text-xs text-muted">เปิด {formatDateTime(c.opened_at as string)}{c.closed_at ? ` · ปิด ${formatDateTime(c.closed_at as string)}` : ""}</span>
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
