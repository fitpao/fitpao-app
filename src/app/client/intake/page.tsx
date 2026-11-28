import { CircleCheck } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { IntakeForm } from "@/components/intake/intake-form";
import { PageHeader } from "@/components/ui/misc";
import type { ClientIntake } from "@/types/db";
import { HealthNudge } from "@/components/onsite/health-check";
import { healthState, type HealthRow } from "@/lib/health-check";

export const metadata = { title: "แบบประเมินสุขภาพและเป้าหมาย" };

const STATUS: Record<ClientIntake["status"], { text: string; tone: string } | null> = {
  draft: null,
  submitted: { text: "ส่งแล้ว รอเทรนเนอร์จัดแผน แก้ไขแล้วส่งใหม่ได้", tone: "bg-brand-soft" },
  clearance: { text: "รอใบรับรองแพทย์ว่าออกกำลังกายได้ แนบไฟล์ในขั้นที่ 1 ส่งให้โค้ชออนไลน์ทางแชท หรือนำฉบับจริงให้เทรนเนอร์ที่ยิมดู เริ่มได้หลังเทรนเนอร์ได้รับ", tone: "bg-red-soft" },
  approved: { text: "เทรนเนอร์ตรวจแล้ว ถ้าข้อมูลสุขภาพเปลี่ยน แก้ไขแล้วกดส่งอีกครั้ง", tone: "bg-green-soft" },
};

export default async function IntakePage() {
  const me = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase.from("client_intakes").select("*").eq("client_id", me.id).maybeSingle();
  const intake = data as ClientIntake | null;
  const s = intake ? STATUS[intake.status] : null;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แบบประเมินสุขภาพและเป้าหมาย" description="ใช้เวลาประมาณ 5 นาที เทรนเนอร์ใช้ข้อมูลนี้จัดโปรแกรมฝึกและแผนอาหารให้เหมาะกับคุณ" />
      <p className="flex items-start gap-2 rounded-md bg-surface-2 px-4 py-2.5 text-sm">
        <CircleCheck size={18} className="mt-0.5 shrink-0 text-green" aria-hidden />
        <span><b>ทำครั้งเดียว ใช้ทั้งเทรนออนไลน์และออนไซด์</b> · โค้ชออนไลน์และเทรนเนอร์ที่ยิมที่คุณมีแพ็กด้วยใช้ข้อมูลชุดเดียวกัน (เทรนเนอร์ที่ยิมเห็นเฉพาะส่วนที่ใช้เทรนและจัดแผนอาหาร)</span>
      </p>
      {s && <p role="status" className={`rounded-md px-4 py-3 text-[15px] ${s.tone}`}>{s.text}</p>}
      <HealthNudge row={intake as unknown as HealthRow | null} back="/client/intake" hasSession={false} />
      {intake?.health_done_at && !healthState(intake as unknown as HealthRow).asked && !healthState(intake as unknown as HealthRow).expired && (
        <p className="rounded-md bg-surface-2 px-4 py-3 text-sm text-muted">ทำครั้งเดียวแล้วเก็บไว้ใช้ต่อ ไม่ต้องทำใหม่ทุกครั้ง ถ้ามีอาการใหม่ บาดเจ็บ หรือเปลี่ยนยา แก้ในขั้นที่ 1 แล้วกดบันทึก โค้ชจะเห็นว่าเปลี่ยนอะไร</p>
      )}
      <IntakeForm userId={me.id} initial={intake} reviewHealth={!!intake && (healthState(intake as unknown as HealthRow).asked || healthState(intake as unknown as HealthRow).expired)} />
    </div>
  );
}
