import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/one";
import { answerConnection } from "@/actions/seats";
import { AdminNotice } from "@/components/admin/notice";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เชื่อมแอปกับโค้ช" };

/** a coach asked to connect (README 6.68): the client says yes or no; requests last 7 days */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const { data } = await (await createClient()).from("trainer_client_seats")
    .select("trainer_id, reserved_until, trainer:profiles!trainer_client_seats_trainer_id_fkey(full_name)")
    .eq("client_id", me.id).eq("kind", "connected").eq("status", "reserved").gt("reserved_until", new Date().toISOString());
  const asks = (data ?? []) as unknown as { trainer_id: string; reserved_until: string; trainer: { full_name: string } | { full_name: string }[] | null }[];
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <PageHeader title="เชื่อมแอปกับโค้ช" description="โค้ชที่คุณเทรนด้วยอยู่แล้วขอเชื่อมแอป เพื่อส่งโปรแกรม แผนอาหาร และตรวจฟอร์มให้คุณในแอป คุณจ่ายค่าเทรนกับโค้ชตามที่ตกลงกันเอง ไม่ต้องซื้อแพ็กเกจในแอป" />
      <AdminNotice error={sp.error} />
      {asks.length === 0 ? <EmptyState title="ไม่มีคำขอที่รออยู่" /> : asks.map((a) => (
        <div key={a.trainer_id} className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
          <p className="text-[17px] font-semibold">{one(a.trainer)?.full_name ?? "โค้ช"}</p>
          <p className="text-sm text-muted">ข้อมูลที่โค้ชเห็นเหมือนลูกค้าออนไลน์ทั่วไป (แบบประเมิน บันทึกการฝึกและอาหาร) ยกเลิกการเชื่อมได้ทุกเมื่อในแชทกับโค้ชหรือแจ้งแอดมิน</p>
          <div className="flex gap-2">
            <form action={answerConnection} className="flex-1"><input type="hidden" name="trainer_id" value={a.trainer_id} /><input type="hidden" name="answer" value="yes" /><SubmitButton className="w-full">ยืนยันเชื่อมแอป</SubmitButton></form>
            <form action={answerConnection}><input type="hidden" name="trainer_id" value={a.trainer_id} /><input type="hidden" name="answer" value="no" /><SubmitButton variant="ghost">ไม่ใช่</SubmitButton></form>
          </div>
        </div>
      ))}
    </div>
  );
}
