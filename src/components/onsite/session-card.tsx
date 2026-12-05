import Link from "next/link";
import { CalendarClock, MapPin, PenLine } from "lucide-react";
import { canCheckIn, canDispute, canReportAbsent, STATUS_LABEL } from "@/lib/onsite";
import type { SessionRow } from "@/lib/onsite-data";
import { cancelSession, disputeAbsence, reportAbsent, saveTrainerNote, setSessionPrep, startCheckin } from "@/actions/onsite";
import { PREP_PRESETS, prepFor, prepProgress } from "@/lib/session-prep";
import { Badge } from "@/components/ui/misc";
import { Input, Textarea } from "@/components/ui/field";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";
import { HealthCheckBox } from "@/components/onsite/health-check";
import type { HealthInfo } from "@/lib/health-check-data";
import { logText } from "@/lib/session-log";
import { signMode } from "@/lib/signature";

const when = (iso: string) => new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));
const tone = { booked: "blue", done: "green", canceled: "neutral", late_cancel: "yellow", no_show_client: "red", no_show_trainer: "red" } as const;

/** one session, with what this side can do now (cancel, check in, report absent, dispute, note); the trainer also sees the client's health check before it starts */
export function SessionCard({ s, as, now, health }: { s: SessionRow; as: "client" | "trainer"; now: number; health?: HealthInfo }) {
  const healthOk = !health || health.state.canTrain;
  const start = Date.parse(s.starts_at);
  const other = as === "trainer" ? s.client?.full_name : s.trainer?.full_name;
  // signing for the session (README 6.67): undefined signed_at = that SQL isn't run yet, so no button
  const sign = s.signed_at === undefined ? null : signMode(s, now, canCheckIn);
  const mayDispute = !s.disputed_at && canDispute(s.reported_at, now) && ((as === "client" && s.status === "no_show_client") || (as === "trainer" && s.status === "no_show_trainer"));
  return (
    <article className="flex flex-col gap-2 rounded-[12px] border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold"><CalendarClock size={16} aria-hidden />{when(s.starts_at)}</span>
        <Badge tone={tone[s.status]}>{STATUS_LABEL[s.status]}</Badge>
        {s.disputed_at && !s.resolved_at && <Badge tone="yellow">รอแอดมินตัดสิน</Badge>}
        {s.resolved_at && <Badge tone="neutral">แอดมินตัดสินแล้ว</Badge>}
        {s.signed_at && <Badge tone="green">ลูกค้าลงชื่อแล้ว</Badge>}
      </div>
      <p className="text-[15px]">{as === "trainer" ? "ลูกค้า" : "เทรนเนอร์"} <span className="font-medium">{other || "-"}</span> <span className="inline-flex items-center gap-1 text-sm text-muted"><MapPin size={14} aria-hidden />{s.pack?.mode === "mobile" ? `นอกยิม · ${s.pack.place_label ?? ""}` : s.gym?.name}</span></p>
      {s.pack?.mode === "mobile" && s.pack.place_address && <p className="text-sm text-muted">{s.pack.place_address}</p>}
      {s.resolution_note && <p className="text-sm text-muted">ผลจากแอดมิน: {s.resolution_note}</p>}
      {as === "trainer" && s.status === "booked" && health !== undefined && <HealthCheckBox sessionId={s.id} info={health} />}
      {as === "trainer" && s.status === "booked" && start > now && <PrepBox s={s} />}
      {s.status === "booked" && (
        <div className="flex flex-wrap gap-2">
          {as === "trainer" && canCheckIn(start, now) && (healthOk
            ? <>
                <form action={startCheckin}><input type="hidden" name="session_id" value={s.id} /><SubmitButton size="sm">เปิด QR เช็คอิน</SubmitButton></form>
                {sign && <Link href={`/trainer/onsite/sign/${s.id}`} className={buttonClass("secondary", "sm")}><PenLine size={16} aria-hidden /> ให้ลูกค้าเซ็นบนเครื่องนี้</Link>}
              </>
            : <p className="w-full text-sm text-muted">เช็คอินได้เมื่อข้อมูลสุขภาพพร้อม: {health?.state.blocker}</p>
          )}
          {as === "client" && canCheckIn(start, now) && <p className="w-full text-sm">ถึงเวลาแล้ว: สแกน QR บนมือถือของเทรนเนอร์ด้วยกล้องมือถือของคุณ</p>}
          {start > now && (
            <form action={cancelSession}>
              <input type="hidden" name="session_id" value={s.id} />
              <ConfirmButton message={as === "client" && start - now < 12 * 3600_000 ? "เหลือไม่ถึง 12 ชั่วโมง ยกเลิกแล้วจะนับเป็น 1 ครั้ง ยืนยัน?" : "ยกเลิกนัดนี้? ครั้งนี้คืนเข้าแพ็ก"} className={buttonClass("secondary", "sm")}>ยกเลิกนัด</ConfirmButton>
            </form>
          )}
          {canReportAbsent(start, now) && (
            <form action={reportAbsent}>
              <input type="hidden" name="session_id" value={s.id} />
              <ConfirmButton message={as === "trainer" ? "ลูกค้าไม่มาใช่ไหม? นับเป็น 1 ครั้ง ลูกค้าโต้แย้งได้ใน 24 ชั่วโมง" : "เทรนเนอร์ไม่มาใช่ไหม? ครั้งนี้คืนเข้าแพ็ก เทรนเนอร์โต้แย้งได้ใน 24 ชั่วโมง"} className={buttonClass("secondary", "sm", "text-red")}>{as === "trainer" ? "ลูกค้าไม่มา" : "เทรนเนอร์ไม่มา"}</ConfirmButton>
            </form>
          )}
        </div>
      )}
      {s.status === "done" && sign === "after" && (
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-2 px-3 py-2 text-sm">
          <span className="min-w-0 flex-1">{as === "trainer" ? "เทรนเสร็จแล้ว ให้ลูกค้าลงชื่อรับการเทรนครั้งนี้" : "ลงชื่อรับการเทรนครั้งนี้ (ภายใน 24 ชั่วโมง)"}</span>
          <Link href={`/${as}/onsite/sign/${s.id}`} className={buttonClass("primary", "sm")}><PenLine size={16} aria-hidden /> {as === "trainer" ? "ให้ลูกค้าเซ็น" : "ลงชื่อ"}</Link>
        </div>
      )}
      {mayDispute && (
        <form action={disputeAbsence} className="flex flex-wrap gap-2">
          <input type="hidden" name="session_id" value={s.id} />
          <Input name="note" required minLength={5} maxLength={500} placeholder="ไม่ถูกต้อง: เล่าสั้น ๆ ว่าเกิดอะไรขึ้น" className="h-9 min-w-0 flex-1" aria-label="ข้อโต้แย้ง" />
          <SubmitButton size="sm" variant="secondary">โต้แย้ง</SubmitButton>
        </form>
      )}
      {as === "trainer" && s.status === "done" && (
        <details open={!s.trainer_note && !s.log?.length}>
          <summary className="cursor-pointer text-sm font-medium text-brand-ink">{s.trainer_note || s.log?.length ? "สรุปหลังเทรน (ลูกค้าเห็น)" : "+ สรุปหลังเทรนให้ลูกค้า"}</summary>
          <form action={saveTrainerNote} className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="session_id" value={s.id} />
            <label className="flex flex-col gap-1 text-sm font-medium">
              ท่าที่ทำ (บรรทัดละท่า)
              <Textarea name="log" defaultValue={logText(s.log)} maxLength={6000} rows={4} placeholder={"Back Squat 60x10, 70x8, 80x6\nPush-up x15, x12\nLeg Press 3x12@120"} className="font-mono text-[14px]" />
              <span className="text-xs font-normal text-muted">น้ำหนัก x ครั้ง คั่นด้วยจุลภาค · x15 = น้ำหนักตัว · 3x12@120 = 3 เซ็ต เซ็ตละ 12 ครั้ง 120 กก.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              โน้ตถึงลูกค้า
              <Textarea name="note" defaultValue={s.trainer_note ?? ""} maxLength={1000} rows={2} placeholder="ทำได้ดี สิ่งที่ต้องฝึกต่อ การบ้าน" />
            </label>
            <div><SubmitButton size="sm" variant="secondary">บันทึกและส่งสรุป</SubmitButton></div>
          </form>
        </details>
      )}
      {as === "client" && s.status === "done" && (
        <a href={`/client/onsite/session/${s.id}`} className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm hover:bg-brand-soft">
          <span className="min-w-0 flex-1 truncate">{s.log?.length ? `ท่าที่ทำ: ${s.log.map((e) => e.name).join(", ")}` : s.trainer_note ? s.trainer_note : "เทรนเสร็จแล้ว ให้คะแนนเทรนเนอร์ได้"}</span>
          <span className="shrink-0 font-semibold text-brand-ink">ดูสรุป →</span>
        </a>
      )}
    </article>
  );
}

/** the trainer: what the client should bring or do for this session, and how many they have ticked (README 6.59) */
function PrepBox({ s }: { s: SessionRow }) {
  const items = prepFor(s.prep_base, s.prep_extra);
  const { ready, total, all } = prepProgress(items, s.prep_done);
  const extra = s.prep_extra ?? [];
  const presets = new Set<string>(PREP_PRESETS);
  const own = extra.filter((x) => !presets.has(x));
  return (
    <details className="rounded-[14px] bg-surface-2 px-3 py-2">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-medium">
        <span>ของที่ลูกค้าต้องเตรียม</span>
        <Badge tone={all ? "green" : ready ? "yellow" : "neutral"}>ลูกค้าเตรียมแล้ว {ready}/{total}</Badge>
        {extra.length > 0 && <span className="text-xs text-muted">ฝากเพิ่ม {extra.length} อย่าง</span>}
      </summary>
      <form action={setSessionPrep} className="mt-2 flex flex-col gap-2.5 pb-1">
        <input type="hidden" name="session_id" value={s.id} />
        <p className="text-xs text-muted">ทุกนัด: {(s.prep_base?.length ? s.prep_base : prepFor(null, null).map((i) => i.label)).join(" · ")} · <a href="/trainer/onsite/setup#prep" className="font-medium text-brand-ink underline">แก้รายการประจำ</a></p>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">ฝากเพิ่มเฉพาะนัดนี้</legend>
          {PREP_PRESETS.map((p) => (
            <label key={p} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:checked]:font-medium">
              <input type="checkbox" name="preset" value={p} defaultChecked={extra.includes(p)} className="size-4" /> {p}
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-medium">
          อื่น ๆ (บรรทัดละอย่าง)
          <Textarea name="own" defaultValue={own.join("\n")} rows={2} maxLength={400} placeholder="เช่น ผลตรวจเลือดล่าสุด" />
          <span className="text-xs font-normal text-muted">รวมได้ 6 อย่าง · ลูกค้าได้รับแจ้งเมื่อมีของใหม่</span>
        </label>
        <div><SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton></div>
      </form>
    </details>
  );
}
