import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { latestReviews } from "@/lib/review-data";
import { adminHideReview, adminShowReview } from "@/actions/reviews";
import { AdminNotice } from "@/components/admin/notice";
import { Stars } from "@/components/reviews/stars";
import { Input } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "รีวิวเทรนเนอร์" };

const FILTERS = [
  { key: "", label: "ล่าสุด" },
  { key: "low", label: "1–2 ดาว" },
  { key: "hidden", label: "ที่ซ่อนอยู่" },
];

/** reviews come only from clients who trained with the trainer; hide one for a rule, never for being negative */
export default async function AdminReviewsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; f?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const f = sp.f === "low" || sp.f === "hidden" ? sp.f : "";
  const rows = await latestReviews({ low: f === "low", hidden: f === "hidden" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="รีวิวเทรนเนอร์" description="รีวิวมาจากลูกค้าที่เทรนจริงเท่านั้น ซ่อนได้เมื่อมีข้อมูลส่วนตัว คำหยาบ หรือไม่เกี่ยวกับการเทรน ไม่ซ่อนเพราะคะแนนต่ำ ทุกการซ่อนถูกบันทึกและผู้เขียนเห็นเหตุผล" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <nav aria-label="ตัวกรอง" className="flex gap-1 rounded-[12px] bg-surface-2 p-1">
        {FILTERS.map((x) => (
          <Link key={x.key} href={x.key ? `/admin/reviews?f=${x.key}` : "/admin/reviews"} aria-current={f === x.key ? "page" : undefined}
            className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${f === x.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{x.label}</Link>
        ))}
      </nav>
      <Panel>
        <PanelHeader title={`รีวิว (${rows.length})`} />
        {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีรีวิว</p> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Stars value={r.rating} /><span className="num text-sm">{r.rating}/5</span>
                  <Link href={`/admin/users/${r.trainer_id}`} className="font-medium hover:underline">{r.trainer}</Link>
                  <span className="text-sm text-muted">จาก <Link href={`/admin/users/${r.client_id}`} className="hover:underline">{r.client}</Link> · {formatDateTime(r.created_at)}</span>
                  {r.hidden_at && <Badge tone="yellow">ซ่อนอยู่</Badge>}
                </p>
                {r.body && <p className="break-words whitespace-pre-line">{r.body}</p>}
                {r.reply && <p className="ml-3 border-l-2 border-line pl-3 text-sm"><span className="block text-xs text-muted">คำตอบจากเทรนเนอร์</span>{r.reply}</p>}
                {r.hidden_at ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm text-muted">เหตุผลที่ซ่อน: {r.hide_reason}</p>
                    <form action={adminShowReview}><input type="hidden" name="review_id" value={r.id} /><SubmitButton size="sm" variant="secondary">แสดงอีกครั้ง</SubmitButton></form>
                  </div>
                ) : (
                  <form action={adminHideReview} className="flex flex-wrap gap-2">
                    <input type="hidden" name="review_id" value={r.id} />
                    <Input name="reason" required minLength={2} maxLength={200} placeholder="เหตุผล เช่น มีเบอร์โทร / คำหยาบ / ไม่เกี่ยวกับการเทรน" className="h-9 w-72" aria-label="เหตุผลที่ซ่อน" />
                    <SubmitButton size="sm" variant="secondary">ซ่อนรีวิว</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
