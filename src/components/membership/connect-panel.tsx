import { Link2, Link2Off } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSwitches } from "@/lib/switches";
import { endConnection, inviteToConnect } from "@/actions/seats";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";

/**
 * On the coach's page of one client (README 6.68, only while trainer_v2 is on): connect the coach's own client to the
 * app without a package (uses one connected seat of the plan), see a request waiting, or end it.
 */
export async function ConnectPanel({ supabase, trainerId, clientId, paid }: { supabase: SupabaseClient; trainerId: string; clientId: string; paid: boolean }) {
  if (!(await getSwitches()).trainer_v2) return null;
  const [{ data: seat }, { data: origin }] = await Promise.all([
    supabase.from("trainer_client_seats").select("status, reserved_until").eq("trainer_id", trainerId).eq("client_id", clientId).eq("kind", "connected").maybeSingle(),
    supabase.from("trainer_client_origins").select("origin").eq("trainer_id", trainerId).eq("client_id", clientId).maybeSingle(),
  ]);
  const live = seat?.status === "active" || (seat?.status === "reserved" && Date.parse(seat.reserved_until as string) > Date.now());
  const o = origin?.origin as string | undefined;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-3 text-[15px]">
      <Link2 size={18} className="shrink-0 text-brand-ink" aria-hidden />
      <span className="min-w-0 flex-1">
        {o === "marketplace" ? "ลูกค้าจากแพลตฟอร์ม: ใช้สิทธิ์ตามแพ็กที่ซื้อ (ไม่ใช้ที่นั่งของคุณ)"
          : o === "review" ? "รอแอดมินตรวจที่มาของลูกค้า (เคยซื้อผ่านแพลตฟอร์ม)"
          : seat?.status === "active" ? "เชื่อมแอปแล้ว: ลูกค้าของคุณ GP 0% ส่งโปรแกรมและแผนอาหารได้โดยไม่ต้องซื้อแพ็ก"
          : live ? "ส่งคำขอเชื่อมแอปแล้ว รอลูกค้ายืนยัน"
          : paid ? "ลูกค้ามีแพ็กเกจอยู่แล้ว เชื่อมเป็นลูกค้าของคุณได้ถ้าต้องการดูแลต่อหลังแพ็กหมด" : "ลูกค้าของคุณเอง? เชื่อมแอปเพื่อเริ่มดูแลโดยไม่ต้องซื้อแพ็ก (ใช้ 1 ที่นั่งของแพ็กสมาชิก)"}
      </span>
      {o !== "marketplace" && o !== "review" && (live ? (
        <form action={endConnection}><input type="hidden" name="client_id" value={clientId} /><ConfirmButton message="ยกเลิกการเชื่อมแอป? ประวัติยังอยู่ ส่งของใหม่ไม่ได้จนกว่าจะเชื่อมใหม่หรือลูกค้าซื้อแพ็ก" className={buttonClass("ghost", "sm", "text-muted")}><Link2Off size={16} aria-hidden /> ยกเลิก</ConfirmButton></form>
      ) : (
        <form action={inviteToConnect}><input type="hidden" name="client_id" value={clientId} /><SubmitButton size="sm" variant="secondary">ขอเชื่อมแอป</SubmitButton></form>
      ))}
    </div>
  );
}
