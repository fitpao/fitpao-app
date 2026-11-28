import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { clientHealthConfirm, trainerClearance, trainerHealthAsk, trainerHealthConfirm } from "@/actions/health-check";
import { CHECK_LABEL, healthState, type HealthRow } from "@/lib/health-check";
import type { HealthInfo } from "@/lib/health-check-data";
import { Badge } from "@/components/ui/misc";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";

const at = (iso: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

/**
 * Before a session at the gym (trainer): the client's PAR-Q+ as they answered it (kept, never retaken for nothing),
 * the last change, then "anything new since last time?". No → one tap, recorded with the session. Yes → the client
 * updates it in the app; check-in waits until they have.
 */
export function HealthCheckBox({ sessionId, info, back = "/trainer/onsite" }: { sessionId?: string; info?: HealthInfo; back?: string }) {
  if (!info?.state.done || !info.row || !info.summary) {
    return (
      <p className="flex items-start gap-2 rounded-md bg-red-soft px-3 py-2 text-sm text-red">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
        ลูกค้ายังไม่ได้ทำแบบประเมินสุขภาพ (PAR-Q+) ให้ทำในแอปก่อนเริ่มฝึก ราว 5 นาที ทำครั้งเดียวแล้วเก็บไว้ใช้ต่อ
      </p>
    );
  }
  const { state: st, summary: sum, row, log } = info;
  const first = log.filter((l) => l.kind === "done").at(-1)?.created_at ?? row.health_done_at!;
  const lastChange = log.find((l) => l.kind === "update");
  const confirmedHere = sessionId ? log.find((l) => l.kind === "confirm" && l.session_id === sessionId) : undefined;
  const line = (k: string, v: string) => <div className="flex gap-3 py-1"><dt className="w-24 shrink-0 text-muted">{k}</dt><dd className="min-w-0 flex-1">{v}</dd></div>;
  return (
    <section className="flex flex-col gap-2 rounded-md border border-line p-3 text-sm" aria-label="ข้อมูลสุขภาพก่อนเริ่ม">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{sessionId ? "ก่อนเริ่ม: ข้อมูลสุขภาพ" : "ข้อมูลสุขภาพ (PAR-Q+)"}</span>
        {st.clearance ? <Badge tone="red">ต้องมีใบรับรองแพทย์</Badge> : sum.parq.length ? <Badge tone="yellow">มีข้อที่ตอบ “ใช่”</Badge> : <Badge tone="green">ผ่าน PAR-Q+</Badge>}
      </div>
      <dl className="divide-y divide-line">
        {line("PAR-Q+", sum.parq.length ? sum.parq.join(" · ") : "ตอบ “ไม่ใช่” ทุกข้อ")}
        {sum.conditions && line("โรคประจำตัว", sum.conditions)}
        {sum.medications && line("ยาที่ลูกค้าบันทึก", sum.medications)}
        {line("บาดเจ็บ", sum.injuries.length ? sum.injuries.join(", ") : "ไม่มี")}
        {sum.surgeries && line("ผ่าตัด", sum.surgeries)}
        {sum.pregnant && line("อื่น ๆ", "ตั้งครรภ์หรือคลอดภายใน 12 เดือน")}
      </dl>
      <p className="text-xs text-muted">
        ทำครั้งแรก {at(first)} · ตรวจล่าสุด {st.checkedAt ? at(st.checkedAt) : "-"}
        {lastChange?.changes.length ? <span className="mt-1 block text-ink">เปลี่ยนล่าสุด {at(lastChange.created_at)}: {lastChange.changes.join(" · ")}</span> : null}
      </p>
      {st.clearance ? (
        <div className="flex flex-col gap-2 rounded-md bg-red-soft px-3 py-2.5">
          <p className="flex items-start gap-2 text-red"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />ตาม PAR-Q+ ต้องมีใบรับรองแพทย์ว่าออกกำลังกายได้ก่อน ยังเริ่มเซสชันไม่ได้</p>
          <p>ให้ลูกค้าแสดงใบรับรองฉบับจริง (กระดาษหรือในมือถือ) ตรวจชื่อ วันที่ และลายมือชื่อแพทย์ แล้วกดบันทึก แอปไม่เก็บสำเนาไว้ที่คุณ</p>
          <form action={trainerClearance}>
            <input type="hidden" name="client_id" value={row.client_id} />
            <input type="hidden" name="back" value={back} />
            <SubmitButton size="sm" variant="secondary"><ShieldCheck size={16} aria-hidden /> ดูใบรับรองแพทย์แล้ว</SubmitButton>
          </form>
        </div>
      ) : st.asked ? (
        <p className="rounded-md bg-yellow-soft px-3 py-2"><b>รอลูกค้าอัปเดตในแอป</b>{row.health_ask_note ? `: ${row.health_ask_note}` : ""} · ส่งคำขอ {at(row.health_ask_at!)} พออัปเดตแล้วจะเห็นว่าเปลี่ยนอะไร</p>
      ) : st.expired ? (
        <p className="rounded-md bg-yellow-soft px-3 py-2"><b>ครบ 12 เดือนแล้ว</b> PAR-Q+ ใช้ได้ไม่เกิน 12 เดือน ให้ลูกค้าเปิดแอป ทบทวนคำตอบเดิม แล้วกดยืนยันหรือแก้ (ไม่ต้องกรอกใหม่)</p>
      ) : confirmedHere ? (
        <p className="flex items-center gap-2 rounded-md bg-green-soft px-3 py-2 text-green"><ShieldCheck size={16} aria-hidden />ถามแล้ว {at(confirmedHere.created_at)}: ไม่มีอะไรเปลี่ยน</p>
      ) : !sessionId ? (
        <p className="flex items-center gap-2 rounded-md bg-green-soft px-3 py-2 text-green"><ShieldCheck size={16} aria-hidden />พร้อมเทรน ก่อนเริ่มแต่ละนัด ถามลูกค้าว่ามีอะไรเปลี่ยนไหม (ในการ์ดนัด)</p>
      ) : (
        <div className="flex flex-col gap-2 rounded-md bg-surface-2 px-3 py-2.5">
          <p><b>ถามลูกค้าก่อนเริ่ม:</b> ตั้งแต่ครั้งก่อน มีอาการใหม่ บาดเจ็บ เปลี่ยนยา ไปหาหมอ หรือรู้สึกไม่สบายไหม?</p>
          <div className="flex flex-wrap items-start gap-2">
            <form action={trainerHealthConfirm}><input type="hidden" name="session_id" value={sessionId} /><SubmitButton size="sm">ไม่มีอะไรเปลี่ยน</SubmitButton></form>
            <details className="min-w-0 flex-1 basis-60">
              <summary className={buttonClass("secondary", "sm", "cursor-pointer list-none")}>มีอัปเดต</summary>
              <form action={trainerHealthAsk} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="session_id" value={sessionId} />
                <Input name="note" maxLength={200} placeholder="ลูกค้าบอกว่าอะไร เช่น ปวดเข่าขวาตอนขึ้นบันได (ไม่บังคับ)" aria-label="ลูกค้าแจ้งว่าอะไรเปลี่ยน" className="h-9 min-w-0 flex-1 basis-56" />
                <SubmitButton size="sm" variant="secondary">ส่งคำขอให้อัปเดต</SubmitButton>
              </form>
              <p className="mt-1 text-xs text-muted">ข้อมูลสุขภาพให้ลูกค้าแก้เองในแอป เทรนเนอร์ไม่แก้แทน ระหว่างรอยังเช็คอินไม่ได้</p>
            </details>
          </div>
        </div>
      )}
      {log.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">ประวัติการตรวจ ({log.length})</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {log.map((l, i) => (
              <li key={i} className="flex flex-wrap gap-x-2 text-muted">
                <span className="num">{at(l.created_at)}</span>
                <span className="text-ink">{CHECK_LABEL[l.kind] ?? l.kind}</span>
                <span>โดย{l.by_role === "client" ? "ลูกค้า" : l.by?.full_name ?? "เทรนเนอร์"}</span>
                {l.changes.length > 0 && <span className="w-full text-ink">{l.changes.join(" · ")}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * The client side: their health answers are needed before training (never done, a coach asked for an update, or
 * 12 months passed). Links to the form with the old answers in place; after 12 months or a request they can also
 * confirm that nothing changed.
 */
export function HealthNudge({ row, back = "/client/onsite", hasSession }: { row: HealthRow | null; back?: string; hasSession: boolean }) {
  const st = healthState(row);
  if (st.done && !st.asked && !st.expired) return null;
  if (!st.done && !hasSession) return null;
  const text = !st.done
    ? "ก่อนเทรนครั้งแรก ทำแบบประเมินสุขภาพ (PAR-Q+) ราว 5 นาที ทำครั้งเดียวแล้วเก็บไว้ใช้ต่อ"
    : st.asked
      ? `โค้ชขอให้อัปเดตข้อมูลสุขภาพ${row?.health_ask_note ? ` เรื่อง: ${row.health_ask_note}` : ""} คำตอบเดิมอยู่ครบ แก้เฉพาะส่วนที่เปลี่ยนแล้วกดบันทึก`
      : "ครบ 12 เดือนแล้ว (PAR-Q+ ใช้ได้ไม่เกิน 12 เดือน) ทบทวนคำตอบเดิม ถ้ายังถูกต้องทุกข้อกดยืนยัน ถ้ามีอะไรเปลี่ยนแก้แล้วกดบันทึก";
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md bg-yellow-soft px-4 py-3 text-[15px]">
      <p><b className="block">{!st.done ? "ทำแบบประเมินสุขภาพก่อนเทรน" : "ทบทวนข้อมูลสุขภาพก่อนเทรน"}</b>{text}</p>
      <div className="flex flex-wrap gap-2">
        {back !== "/client/intake" && <Link href="/client/intake" className={buttonClass("primary", "sm")}>{st.done ? "เปิดข้อมูลสุขภาพ" : "ทำแบบประเมิน"}</Link>}
        {st.done && (
          <form action={clientHealthConfirm}><input type="hidden" name="back" value={back} /><SubmitButton size="sm" variant="secondary">ทบทวนแล้ว ยังเหมือนเดิมทุกข้อ</SubmitButton></form>
        )}
      </div>
    </div>
  );
}
