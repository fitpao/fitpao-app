import Link from "next/link";
import { ArrowRight, Check, Hourglass } from "lucide-react";
import { GuideIcon, GuideRing } from "./guide-icon";
import { Panel } from "@/components/ui/misc";
import { hideGuide } from "@/actions/guide";
import { guideDone, guideMissions, guideVisible, nextMission, type GuideState } from "@/lib/guide";

/** Getting-started card on the home page: the 6 missions, done ticks, and the next step */
export function GuideCard({ state }: { state: GuideState | null }) {
  if (!state || !guideVisible(state)) return null;
  const ms = guideMissions(state);
  const n = guideDone(ms);
  const cur = nextMission(ms);
  const coach = state.role === "trainer";
  return (
    <Panel id="guide" className="overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <GuideRing n={n} total={ms.length} />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">{coach ? "เริ่มต้นเป็นโค้ชฟิตเป้า" : "เริ่มต้นกับโค้ชของคุณ"}</h2>
          <p className="text-xs text-muted">{coach ? "6 ภารกิจ ดูแลลูกค้าคนแรกให้ครบทุกขั้น" : "6 ภารกิจ ใช้ฟิตเป้าได้ครบในวันแรก"}</p>
        </div>
        <form action={hideGuide}>
          <button type="submit" className="rounded-full px-2.5 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink">ซ่อน</button>
        </form>
      </div>
      <ol className="divide-y divide-line">
        {ms.map((m, i) => {
          const isNext = m === cur;
          return (
            <li key={m.key} className={`flex items-center gap-3 px-4 py-2.5 ${isNext ? "bg-brand-soft/50" : ""}`}>
              {m.done ? (
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-green text-on-accent" aria-label="เสร็จแล้ว">
                  <Check size={16} strokeWidth={3} />
                </span>
              ) : (
                <span className="icon-tile grid size-8 shrink-0 place-items-center rounded-full">
                  <GuideIcon m={m} size={24} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] ${m.done ? "text-muted line-through decoration-line" : "font-medium"}`}>
                  <span className="num mr-1 text-muted">{i + 1}.</span>
                  {m.title}
                </span>
                {!m.done && m.wait && (
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                    <Hourglass size={12} aria-hidden /> {m.wait}
                  </span>
                )}
              </span>
              {isNext && !m.wait && m.href && (
                <Link href={m.href} className="btn-3d inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-semibold">
                  ไปเลย <ArrowRight size={14} aria-hidden />
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
