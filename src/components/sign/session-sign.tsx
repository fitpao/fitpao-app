import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, MapPin } from "lucide-react";
import type { Profile } from "@/types/db";
import { sessionById } from "@/lib/onsite-data";
import { canCheckIn } from "@/lib/onsite";
import { signMode } from "@/lib/signature";
import { signSession } from "@/actions/paperwork";
import { AdminNotice } from "@/components/admin/notice";
import { SignaturePad } from "@/components/sign/signature-pad";
import { Input } from "@/components/ui/field";
import { PageHeader, Panel } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

const when = (iso: string) => new Intl.DateTimeFormat("th-TH", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

/**
 * Signing for one ที่ยิม session (README 6.67): the trainer hands their phone to the client, or the client signs on
 * their own. Same page for both; the action checks who may sign and when.
 */
export async function SessionSign({ me, sessionId, error }: { me: Profile; sessionId: string; error?: string }) {
  const s = await sessionById(sessionId);
  const mine = s && (me.role === "trainer" ? s.trainer_id : s.client_id) === me.id;
  if (!s || !mine) notFound();
  const home = me.role === "trainer" ? "/trainer/onsite" : "/client/onsite";
  const mode = s.signed_at === undefined ? null : signMode(s, Date.now(), canCheckIn);
  const clientName = s.client?.full_name ?? "";
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <Link href={home} className="text-sm font-medium text-brand-ink">← เทรนที่ยิม</Link>
      <PageHeader title={me.role === "trainer" ? "ให้ลูกค้าลงชื่อรับการเทรน" : "ลงชื่อรับการเทรน"} description={me.role === "trainer" ? "ส่งเครื่องให้ลูกค้าเซ็นด้วยนิ้ว ใช้แทนการสแกน QR ได้" : undefined} />
      <AdminNotice error={error} />
      <Panel className="flex flex-col gap-1 p-4 text-[15px]">
        <p className="font-semibold">{clientName || "ลูกค้า"} <span className="font-normal text-muted">กับ {s.trainer?.full_name ?? "เทรนเนอร์"}</span></p>
        <p className="inline-flex items-center gap-1.5 text-muted"><CalendarClock size={16} aria-hidden />{when(s.starts_at)}</p>
        <p className="inline-flex items-center gap-1.5 text-muted"><MapPin size={16} aria-hidden />{s.pack?.mode === "mobile" ? `นอกยิม · ${s.pack.place_label ?? ""}` : s.gym?.name}</p>
      </Panel>
      {!mode ? (
        <Panel className="p-4 text-[15px]">
          {s.signed_at ? <p className="font-semibold text-green">ลงชื่อแล้ว</p> : <p className="text-muted">ตอนนี้ลงชื่อนัดนี้ไม่ได้ ลงชื่อได้ตั้งแต่ 30 นาทีก่อนนัด ถึง 24 ชั่วโมงหลังเวลานัด (เมื่อเช็คอินแล้ว)</p>}
        </Panel>
      ) : (
        <form action={signSession} className="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
          <input type="hidden" name="session_id" value={s.id} />
          {mode === "checkin" && <p className="rounded-[10px] bg-brand-soft px-3 py-2 text-sm text-brand-ink">ลงชื่อแล้วนับเป็นการเช็คอิน ใช้ 1 ครั้งของแพ็ก (เหมือนสแกน QR)</p>}
          <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อผู้ลงชื่อ<Input name="signer_name" defaultValue={clientName} required maxLength={120} autoComplete="off" /></label>
          <SignaturePad required label="ลายเซ็นลูกค้า" />
          <label className="flex items-start gap-2 text-[15px]">
            <input type="checkbox" name="agree" required className="mt-1 size-4 accent-[var(--brand)]" />
            <span>ข้าพเจ้ายืนยันว่าได้รับการฝึกกับเทรนเนอร์ครั้งนี้ ตามวันเวลาข้างต้น</span>
          </label>
          <SubmitButton size="lg" className="w-full">ยืนยันและลงชื่อ</SubmitButton>
          <p className="text-xs text-muted">ลายเซ็นเก็บเป็นหลักฐานการรับบริการในแอป ลูกค้าและเทรนเนอร์ดูย้อนหลังได้ ถ้าเซ็นบนเครื่องเทรนเนอร์ ลูกค้าจะได้รับแจ้งเตือนทุกครั้ง</p>
        </form>
      )}
    </div>
  );
}
