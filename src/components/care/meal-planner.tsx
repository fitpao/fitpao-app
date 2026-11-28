// Who plans the meals and supplements (README 6.43): the client's card to pick, the trainer's box to accept, and the
// read-only note on the side that doesn't plan. The database decides; these show it.
import { CheckCircle2, Clock, Eye, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { askMealPlanner, answerMealPlanner, withdrawMealPlanner } from "@/actions/meal-planner";
import { SIDE_LABEL, firstName, readOnlyNote, type PlannerState } from "@/lib/meal-planner";

/** the client's card on อาหาร and อาหารเสริม: who plans now, and (training with two people) ask the other one */
export function PlannerCard({ s, back }: { s: PlannerState | null; back: string }) {
  if (!s || (s.choices.length < 2 && !s.pending)) return null;
  const others = s.choices.filter((c) => c.id !== s.planner?.id);
  return (
    <section aria-label="ผู้วางแผนอาหาร" className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-navy"><UtensilsCrossed size={20} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">ผู้วางแผนอาหารและอาหารเสริม</p>
          <p className="font-semibold">{s.planner ? <>{s.planner.name}{s.planner.side && <span className="font-normal text-muted"> · {SIDE_LABEL[s.planner.side]}</span>}</> : "ยังไม่มี"}</p>
        </div>
      </div>
      <p className="text-sm text-muted">คุณเทรนกับเทรนเนอร์ 2 คน ให้วางแผนคนเดียวจะได้ไม่ซ้อนกัน อีกคนยังเห็นแผนและการติ๊กของคุณ แต่แก้ไม่ได้</p>
      {s.pending ? (
        <form action={withdrawMealPlanner} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-yellow-soft px-3 py-2.5">
          <input type="hidden" name="back" value={back} />
          <span className="inline-flex items-center gap-1.5 text-sm"><Clock size={16} aria-hidden /> รอ{firstName(s.pending.name)}ตอบรับ</span>
          <Button type="submit" size="sm" variant="ghost">ยกเลิกคำขอ</Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {others.map((c) => (
            <form key={c.id} action={askMealPlanner}>
              <input type="hidden" name="trainer_id" value={c.id} />
              <input type="hidden" name="back" value={back} />
              <Button type="submit" size="sm" variant="secondary">ขอให้{firstName(c.name)}วางแผนแทน <span className="font-normal text-muted">({SIDE_LABEL[c.side]})</span></Button>
            </form>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The trainer's box above a client's meals: a request waiting for them (accept or not), or — when someone else
 * plans — who that is and how it changes. Nothing when they plan and nothing waits.
 */
export function PlannerBox({ s, me, clientName, back }: { s: PlannerState | null; me: string; clientName: string; back: string }) {
  if (!s) return null;
  const mine = s.pending?.trainer_id === me ? s.pending : null;
  const who = firstName(clientName);
  if (mine)
    return (
      <section aria-label="คำขอวางแผนอาหาร" className="flex flex-col gap-3 rounded-[14px] border border-brand bg-surface p-4">
        <div className="flex items-center gap-3">
          <Avatar name={clientName} size={40} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{who}ขอให้คุณวางแผนอาหารและอาหารเสริม</p>
            <p className="text-sm text-muted">ตอนนี้{s.planner ? `${s.planner.name}${s.planner.side ? ` (${SIDE_LABEL[s.planner.side]})` : ""} ` : "ยังไม่มีใคร"}เป็นผู้วางแผน ถ้ารับ คุณแก้แผนได้ และอีกฝั่งดูได้อย่างเดียว</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={answerMealPlanner}>
            <input type="hidden" name="pick_id" value={mine.id} /><input type="hidden" name="accept" value="1" /><input type="hidden" name="back" value={back} />
            <Button type="submit"><CheckCircle2 size={16} aria-hidden /> รับวางแผน</Button>
          </form>
          <form action={answerMealPlanner}>
            <input type="hidden" name="pick_id" value={mine.id} /><input type="hidden" name="accept" value="0" /><input type="hidden" name="back" value={back} />
            <Button type="submit" variant="ghost">ยังไม่รับ</Button>
          </form>
        </div>
      </section>
    );
  const note = readOnlyNote(s, me, clientName);
  if (!note) return null;
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
      <Eye size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
      <span>{note}</span>
    </p>
  );
}
