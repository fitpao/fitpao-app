import { CalendarPlus, CalendarSync, MapPin, Navigation, X } from "lucide-react";
import type { SessionRow } from "@/lib/onsite-data";
import { mapsUrl } from "@/lib/my-sessions";
import { cancelSession, clientMoveSession } from "@/actions/onsite";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SlotPicker } from "@/components/onsite/slot-picker";
import { freeToChange, whenShort, whereText } from "@/components/onsite/next-up";

const chip = "inline-flex h-8 items-center gap-1 rounded-full border border-line px-2.5 text-[13px] font-medium text-ink hover:bg-surface-2";

/** a later session: when, who, where, and quick buttons with words (calendar, map, move, cancel) */
export function UpcomingRow({ s, now, starts }: { s: SessionRow; now: number; starts: number[] }) {
  const { d, time } = whenShort(s.starts_at, now);
  const free = freeToChange(s, now);
  const gym = s.pack?.mode !== "mobile" ? s.gym : null;
  return (
    <li className="flex gap-3 px-4 py-3">
      <div className="num w-[68px] shrink-0 self-start rounded-xl bg-surface-2 py-1.5 text-center">
        <p className="text-xs text-muted">{d}</p>
        <p className="text-lg leading-tight font-bold">{time}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{s.trainer?.full_name ?? "เทรนเนอร์"}</p>
          <p className="flex items-center gap-1 text-sm text-muted"><MapPin size={14} aria-hidden /> <span className="truncate">{whereText(s)}</span></p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <a href={`/client/onsite/calendar/${s.id}`} className={chip}><CalendarPlus size={14} aria-hidden /> ลงปฏิทิน</a>
          {gym && <a href={mapsUrl(gym)} target="_blank" rel="noopener noreferrer" className={chip}><Navigation size={13} aria-hidden /> นำทาง</a>}
          {free && (
            <form action={cancelSession}>
              <input type="hidden" name="session_id" value={s.id} />
              <ConfirmButton message="ยกเลิกนัดนี้? ครั้งนี้คืนเข้าแพ็ก" className={`${chip} text-red`}><X size={14} aria-hidden /> ยกเลิก</ConfirmButton>
            </form>
          )}
        </div>
        {free && (
          <details>
            <summary className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-medium text-brand-ink"><CalendarSync size={14} aria-hidden /> เลื่อนนัด</summary>
            <div className="mt-2"><SlotPicker packId={s.pack_id} starts={starts} action={clientMoveSession} cta="เลื่อน" hidden={{ session_id: s.id }} /></div>
          </details>
        )}
      </div>
    </li>
  );
}
