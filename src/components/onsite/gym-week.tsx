import { Check, Dumbbell, Flame, Minus, Trophy, X } from "lucide-react";
import { gymStats, gymWeek, type GymDay } from "@/lib/my-sessions";

const DAY = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
const WORD: Record<GymDay, string> = { done: "เทรนแล้ว", booked: "มีนัด", missed: "พลาด", free: "ว่าง" };

/** this week at the gym, the streak, totals and the next badge (README 6.44) */
export function GymWeek({ sessions, today }: { sessions: { starts_at: string; status: string; checked_in_at?: string | null }[]; today: string }) {
  const days = gymWeek(sessions, today);
  const s = gymStats(sessions, today);
  if (!s.total && days.every((d) => d.state === "free")) return null;
  return (
    <section aria-label="สัปดาห์นี้ที่ยิม" data-gym-week className="flex flex-col gap-4 rounded-[16px] border border-line bg-surface px-4 py-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">สัปดาห์นี้ที่ยิม</h2>
        {s.streak > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-sm font-semibold text-brand-ink"><Flame size={16} aria-hidden /> ต่อเนื่อง {s.streak} สัปดาห์</span>}
      </div>
      <ul className="grid grid-cols-7 gap-1" aria-label="7 วันของสัปดาห์นี้">
        {days.map((d, i) => {
          const isToday = d.date === today;
          const base = `grid size-10 place-items-center rounded-full sm:size-11 ${isToday ? "ring-2 ring-navy ring-offset-2 ring-offset-surface" : ""}`;
          const dot =
            d.state === "done" ? <span className={`${base} bg-green text-white`}><Check size={20} strokeWidth={3} aria-hidden /></span> :
            d.state === "booked" ? <span className={`${base} bg-brand-soft text-brand-ink`}><Dumbbell size={18} aria-hidden /></span> :
            d.state === "missed" ? <span className={`${base} border border-dashed border-red bg-red-soft text-red`}><X size={16} strokeWidth={2.5} aria-hidden /></span> :
            <span className={base}><Minus size={14} className="text-line" aria-hidden /></span>;
          return (
            <li key={d.date} className="flex flex-col items-center gap-1" aria-label={`${DAY[i]}${isToday ? " (วันนี้)" : ""}: ${WORD[d.state]}`}>
              {dot}
              <span className={`text-xs ${isToday ? "font-bold text-ink" : "text-muted"}`} aria-hidden>{DAY[i]}</span>
            </li>
          );
        })}
      </ul>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-surface-2 px-2 py-2.5"><p className="num text-2xl font-bold">{s.total}</p><p className="text-xs text-muted">ครั้งทั้งหมด</p></div>
        <div className="rounded-2xl bg-surface-2 px-2 py-2.5"><p className="num text-2xl font-bold">{s.month}</p><p className="text-xs text-muted">เดือนนี้</p></div>
        <div className="rounded-2xl bg-yellow-soft px-2 py-2.5"><Trophy size={22} className="mx-auto text-[#c98a00]" aria-hidden /><p className="mt-0.5 truncate text-xs font-semibold">{s.badge ?? "ยังไม่มีป้าย"}</p></div>
      </div>
      {s.next && (
        <div>
          <div className="flex justify-between gap-2 text-sm"><span>อีก <b className="num">{s.next.left}</b> ครั้ง ได้ป้าย <b>“{s.next.name}”</b></span><span className="num text-muted">{s.total}/{s.next.at}</span></div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.round((s.total / s.next.at) * 100))}%` }} /></div>
        </div>
      )}
    </section>
  );
}
