import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarPlus, Dumbbell, MessageCircle, Sparkles, Trophy } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { sessionById } from "@/lib/onsite-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { recapOf, type LogEx } from "@/lib/session-log";
import { reviewsBy } from "@/lib/review-data";
import { ReviewForm } from "@/components/reviews/review-form";
import { Avatar, Panel, PanelHeader } from "@/components/ui/misc";
import { whenShort, whereText } from "@/components/onsite/next-up";

export const metadata = { title: "สรุปหลังเทรน" };

/**
 * สรุปหลังเทรน (README 6.45): what was done in one session at the gym — exercises, sets and weights, new bests
 * against the client's earlier sessions — the trainer's note, and the stars for the trainer, on one page.
 */
export default async function SessionRecap({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole("client");
  const { id } = await params;
  const s = await sessionById(id);
  if (!s || s.client_id !== me.id) notFound();
  const now = Date.now();
  const log = (s.log ?? []) as LogEx[];
  const { data: before } = await createAdminClient().from("onsite_sessions").select("log").eq("client_id", me.id).eq("status", "done").lt("starts_at", s.starts_at).not("log", "is", null).order("starts_at", { ascending: false }).limit(60);
  const r = recapOf(log, ((before ?? []) as { log: LogEx[] }[]).map((x) => x.log));
  const mine = (await reviewsBy(me.id)).find((x) => x.trainer_id === s.trainer_id) ?? null;
  const trainer = s.trainer?.full_name ?? "เทรนเนอร์";
  const { d, time } = whenShort(s.starts_at, now);
  const stat = (icon: React.ReactNode, n: React.ReactNode, label: string) => (
    <div className="flex flex-col items-center gap-0.5 rounded-2xl bg-white/15 px-2 py-2.5 text-center">{icon}<p className="num text-xl leading-tight font-bold">{n}</p><p className="text-xs opacity-85">{label}</p></div>
  );
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/client/onsite" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> นัดของฉัน</Link>
      <section aria-label="สรุปหลังเทรน" className="rounded-[24px] bg-[linear-gradient(135deg,#ff7a45,#e2461c)] p-5 text-white shadow-[var(--shadow-card)]">
        <p className="flex items-center gap-2 text-sm font-semibold opacity-90"><Sparkles size={16} aria-hidden /> สรุปหลังเทรน</p>
        <p className="mt-1 text-[26px] leading-tight font-bold">{s.status !== "done" ? "ยังไม่จบเซสชัน" : r.bests.length ? `สถิติใหม่ ${r.bests.length} ท่า!` : "เทรนเสร็จแล้ว เก่งมาก!"}</p>
        <p className="mt-1 text-sm opacity-90">{d} {time} · กับ{trainer} · {whereText(s)}</p>
        {log.length > 0 && (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {stat(<Dumbbell size={18} aria-hidden />, r.exercises, "ท่า")}
            {stat(<span className="text-sm font-bold">×</span>, r.sets, "เซ็ต")}
            {stat(<Trophy size={18} aria-hidden />, r.volume ? r.volume.toLocaleString("th-TH") : "—", "กก. รวม")}
          </div>
        )}
      </section>

      {r.bests.length > 0 && (
        <Panel className="flex flex-col gap-2 border-2 border-yellow p-4">
          <p className="flex items-center gap-2 font-semibold"><Trophy size={18} className="text-[#c98a00]" aria-hidden /> สถิติใหม่</p>
          <ul className="flex flex-col gap-1 text-[15px]">{r.bests.map((x) => <li key={x.name}><b>{x.name}</b> <span className="num">{x.kg} กก.</span> <span className="text-sm text-muted">(เดิม {x.before} กก.)</span></li>)}</ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="ท่าที่ทำ" />
        {log.length === 0 ? <p className="px-4 py-4 text-sm text-muted">{s.status === "done" ? "เทรนเนอร์ยังไม่ได้บันทึกท่า ถ้าบันทึกแล้วจะมีแจ้งเตือน" : "บันทึกหลังจบเซสชัน"}</p> : (
          <ul className="divide-y divide-line">
            {log.map((e, i) => (
              <li key={i} className="flex flex-col gap-1.5 px-4 py-3">
                <p className="font-semibold">{e.name}{r.bests.some((x) => x.name === e.name) && <span className="ml-2 rounded-full bg-yellow-soft px-2 py-0.5 text-xs font-semibold">สถิติใหม่</span>}</p>
                <div className="flex flex-wrap gap-1.5">{e.sets.map((x, j) => <span key={j} className="num rounded-lg bg-surface-2 px-2 py-1 text-sm">{x.kg != null ? `${x.kg} กก.` : "น้ำหนักตัว"} × {x.reps ?? "—"}</span>)}</div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {s.trainer_note && (
        <Panel className="flex gap-3 p-4">
          <Avatar name={trainer} size={40} />
          <div className="min-w-0"><p className="text-sm text-muted">โน้ตจากเทรนเนอร์</p><p className="whitespace-pre-line">{s.trainer_note}</p></div>
        </Panel>
      )}

      {s.status === "done" && (
        <Panel className="flex flex-col gap-2 p-4">
          <p className="font-semibold">{mine ? `คะแนนที่ให้${trainer}` : `ให้คะแนน${trainer}`}</p>
          <ReviewForm trainerId={s.trainer_id} back={`/client/onsite/session/${s.id}`} initial={mine} compact />
          <p className="text-xs text-muted">รีวิวเดียวต่อเทรนเนอร์ แก้ได้ทุกเมื่อ ช่วยลูกค้าคนอื่นเลือกเทรนเนอร์ แสดงชื่อแบบย่อ</p>
        </Panel>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href="/client/onsite" className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-[15px] font-medium hover:bg-surface-2"><CalendarPlus size={18} aria-hidden /> นัดครั้งถัดไป</Link>
        <Link href={`/client/chat/gym/${s.trainer_id}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-[15px] font-medium hover:bg-surface-2"><MessageCircle size={18} aria-hidden /> ถามเทรนเนอร์</Link>
      </div>
    </div>
  );
}
