import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { reviewStats, REPLY_MAX } from "@/lib/reviews";
import { reviewsOf } from "@/lib/review-data";
import { replyReview } from "@/actions/reviews";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { AdminNotice } from "@/components/admin/notice";
import { RatingBars, ReviewItem, ReviewSummary } from "@/components/reviews/stars";
import { Textarea } from "@/components/ui/field";
import { EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "รีวิวของฉัน" };

/** what clients said about the trainer; one reply each, no editing or deleting what they wrote */
export default async function TrainerReviewsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const sp = await searchParams;
  const all = await reviewsOf(me.id, { limit: 200, hidden: true });
  const shown = all.filter((r) => !r.hidden_at);
  const stats = reviewStats(shown.map((r) => r.rating));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เทรนที่ยิม" description="รีวิวจากลูกค้าที่เทรนกับคุณจริง แสดงในหน้าหาเทรนเนอร์ ตอบได้รีวิวละครั้ง" />
      <OnsiteTabs here="/trainer/onsite/reviews" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {all.length === 0 ? (
        <EmptyState title="ยังไม่มีรีวิว" body="หลังเทรนเสร็จ ลูกค้าจะเห็นปุ่มให้คะแนนในหน้า “เทรนที่ยิม” ของเขา" />
      ) : (
        <>
          <Panel className="grid grid-cols-1 items-center gap-4 p-4 sm:grid-cols-[auto_1fr]">
            <ReviewSummary stats={stats} />
            <RatingBars stats={stats} />
          </Panel>
          <Panel>
            <PanelHeader title={`รีวิวทั้งหมด (${all.length})`} />
            <ul>
              {all.map((r) => (
                <ReviewItem key={r.id} r={r} trainerName="คุณ" className={r.hidden_at ? "bg-surface-2/60" : ""}>
                  {r.hidden_at && <p className="text-sm text-muted">ทีมงานซ่อนรีวิวนี้: {r.hide_reason}</p>}
                  {!r.reply && !r.hidden_at && (
                    <form action={replyReview} className="mt-1 flex flex-col gap-2">
                      <input type="hidden" name="review_id" value={r.id} />
                      <Textarea name="reply" maxLength={REPLY_MAX} rows={2} placeholder="ขอบคุณ หรืออธิบายสั้น ๆ (ตอบได้ครั้งเดียว ไม่ใส่ข้อมูลส่วนตัวของลูกค้า)" aria-label="ตอบรีวิว" required />
                      <div><SubmitButton size="sm">ตอบรีวิว</SubmitButton></div>
                    </form>
                  )}
                </ReviewItem>
              ))}
            </ul>
          </Panel>
          <p className="text-xs text-muted">เทรนเนอร์แก้หรือลบรีวิวไม่ได้ ถ้ารีวิวมีข้อมูลส่วนตัว คำหยาบ หรือไม่เกี่ยวกับการเทรน แจ้งทีมงานผ่านแชทช่วยเหลือ ทีมงานไม่ซ่อนรีวิวเพียงเพราะคะแนนต่ำ</p>
        </>
      )}
    </div>
  );
}
