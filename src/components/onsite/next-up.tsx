import { CalendarPlus, CalendarSync, MessageCircle, Navigation, ScanLine, X } from "lucide-react";
import { canCheckIn, canReportAbsent, CANCEL_FREE_H } from "@/lib/onsite";
import type { SessionRow } from "@/lib/onsite-data";
import { countdown, mapsUrl } from "@/lib/my-sessions";
import { cancelSession, clientMoveSession, reportAbsent } from "@/actions/onsite";
import { Avatar } from "@/components/ui/misc";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SlotPicker } from "@/components/onsite/slot-picker";
import { PrepList } from "@/components/onsite/prep-list";
import { prepFor } from "@/lib/session-prep";

export const whenShort = (iso: string, now: number) => {
  const day = (t: number) => new Date(t + 7 * 3600_000).toISOString().slice(0, 10);
  const t = Date.parse(iso);
  const time = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(t));
  const d = day(t) === day(now) ? "วันนี้" : day(t) === day(now + 86_400_000) ? "พรุ่งนี้" : new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" }).format(new Date(t));
  return { d, time };
};
export const whereText = (s: SessionRow) => (s.pack?.mode === "mobile" ? `เทรนเนอร์ไปหาที่${s.pack.place_label ?? ""}` : s.gym?.name ?? "ยิม");
export const freeToChange = (s: SessionRow, now: number) => s.status === "booked" && !s.checked_in_at && Date.parse(s.starts_at) - now >= CANCEL_FREE_H * 3600_000;
const pill = "inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-sm font-medium text-white hover:bg-white/25";

/**
 * The next session as a big card (README 6.44): a countdown, who and where, the one thing to do now (go there, or
 * scan the trainer's QR when check-in opens), quick buttons (calendar, move, cancel) and a get-ready list.
 */
export function NextUp({ s, now, starts }: { s: SessionRow; now: number; starts: number[] }) {
  const start = Date.parse(s.starts_at);
  const mins = Math.round((start - now) / 60_000);
  const open = canCheckIn(start, now);
  const live = !!s.checked_in_at;
  const { d, time } = whenShort(s.starts_at, now);
  const trainer = s.trainer?.full_name ?? "เทรนเนอร์";
  const free = freeToChange(s, now);
  return (
    <section aria-label="นัดถัดไป" data-next-up className="overflow-hidden rounded-[24px] bg-[linear-gradient(150deg,#6a3fe3,#321574)] text-white shadow-[var(--shadow-card)]">
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold opacity-80">{live ? "กำลังเทรนอยู่" : "นัดถัดไป"}</span>
          {!live && <span className={`num rounded-full px-3 py-1 text-sm font-bold ${open ? "bg-white text-brand-ink" : "bg-brand text-white"}`}>{open ? "เช็คอินได้แล้ว" : mins <= 0 ? "เลยเวลานัดแล้ว" : countdown(mins)}</span>}
        </div>
        <p className="num text-[34px] leading-none font-bold">{d} {time}</p>
        <div className="flex items-center gap-3">
          <span className="rounded-full ring-2 ring-white/60"><Avatar name={trainer} size={44} /></span>
          <div className="min-w-0">
            <p className="truncate text-[17px] font-semibold">{trainer}</p>
            <p className="truncate text-sm opacity-85">{whereText(s)}{s.gym?.open_hours && s.pack?.mode !== "mobile" ? ` · เปิด ${s.gym.open_hours}` : ""}</p>
          </div>
        </div>
        {live ? (
          <p className="rounded-2xl bg-white/15 px-4 py-3 text-[15px]">เช็คอินแล้ว เทรนให้สนุก! จบแล้วเทรนเนอร์จะบันทึกท่าที่เล่นให้ดูในหน้านี้</p>
        ) : open ? (
          <p className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-[15px] font-semibold text-brand-ink">
            <ScanLine size={26} className="shrink-0" aria-hidden /> ถึงยิมแล้ว: เปิดกล้องมือถือ สแกน QR บนมือถือของเทรนเนอร์เพื่อเช็คอิน
          </p>
        ) : s.gym && s.pack?.mode !== "mobile" ? (
          <a href={mapsUrl(s.gym)} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white text-[16px] font-bold text-brand-ink shadow-sm">
            <Navigation size={20} aria-hidden /> นำทางไปยิม
          </a>
        ) : null}
        {!live && (
          <div className="flex flex-wrap gap-2">
            <a href={`/client/chat/gym/${s.trainer_id}`} className={pill}><MessageCircle size={16} aria-hidden /> แชท</a>
            <a href={`/client/onsite/calendar/${s.id}`} className={pill}><CalendarPlus size={16} aria-hidden /> ลงปฏิทิน</a>
            {free && (
              <form action={cancelSession}>
                <input type="hidden" name="session_id" value={s.id} />
                <ConfirmButton message="ยกเลิกนัดนี้? ครั้งนี้คืนเข้าแพ็ก" className={pill}><X size={16} aria-hidden /> ยกเลิก</ConfirmButton>
              </form>
            )}
            {canReportAbsent(start, now) && (
              <form action={reportAbsent}>
                <input type="hidden" name="session_id" value={s.id} />
                <ConfirmButton message="เทรนเนอร์ไม่มาใช่ไหม? ครั้งนี้คืนเข้าแพ็ก เทรนเนอร์โต้แย้งได้ใน 24 ชั่วโมง" className={`${pill} bg-red!`}>เทรนเนอร์ไม่มา</ConfirmButton>
              </form>
            )}
          </div>
        )}
        {free && (
          <details className="group rounded-2xl bg-white/10 px-4 py-2.5">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium"><CalendarSync size={16} aria-hidden /> เลื่อนนัด</summary>
            <div className="mt-2.5 flex flex-col gap-2 rounded-xl bg-white p-3 text-ink">
              <p className="text-xs text-muted">เลือกเวลาใหม่ที่เทรนเนอร์ว่าง เวลาเดิมยกเลิกให้ในขั้นเดียว ไม่เสียครั้ง</p>
              <SlotPicker packId={s.pack_id} starts={starts} action={clientMoveSession} cta="เลื่อนไปเวลานี้" hidden={{ session_id: s.id }} />
            </div>
          </details>
        )}
        {!free && !live && !open && mins > 0 && <p className="text-xs opacity-75">เลื่อนหรือยกเลิกฟรีได้ก่อนนัด {CANCEL_FREE_H} ชม. ตอนนี้เลยเวลานั้นแล้ว ถ้ามีเหตุจำเป็นทักเทรนเนอร์</p>}
      </div>
      {!live && <PrepList sessionId={s.id} items={prepFor(s.prep_base, s.prep_extra)} done={s.prep_done ?? []} />}
    </section>
  );
}
