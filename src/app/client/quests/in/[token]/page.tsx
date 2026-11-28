import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCheckinToken, verifyCheckinToken } from "@/lib/checkin-token";
import { questPlayer } from "@/lib/quest-data";
import { qrCheckin, startQuests } from "@/actions/quests";
import { Input, Label } from "@/components/ui/field";
import { PageHeader, Panel } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เช็คอินยิม" };

/** opened by scanning the QR on a partner gym's counter screen; the client confirms (nothing is written on opening) */
export default async function QrCheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const me = await requireRole("client");
  if (!(await getSwitches()).quests) notFound();
  const { token } = await params;
  const t = readCheckinToken(token);
  const { data: gym } = t ? await createAdminClient().from("gyms").select("id, name, area, status, checkin_secret").eq("id", t.gymId).maybeSingle() : { data: null };
  const v = t && gym && gym.status === "active" ? verifyCheckinToken(t, gym.checkin_secret as string) : "bad";
  const player = await questPlayer(me.id);
  const here = `/client/quests/in/${encodeURIComponent(token)}`;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <PageHeader title="เช็คอินยิม" />
      {v !== "ok" ? (
        <Panel className="flex flex-col gap-3 p-5 text-[15px]">
          <p className="text-lg font-semibold">{v === "expired" ? "QR หมดอายุแล้ว" : "QR ไม่ถูกต้อง"}</p>
          <p className="text-muted">{v === "expired" ? "QR ที่เคาน์เตอร์เปลี่ยนทุกนาที สแกนจอที่เคาน์เตอร์อีกครั้ง" : "สแกน QR จากจอเช็คอินที่เคาน์เตอร์ยิมพันธมิตรเท่านั้น"}</p>
          <Link href="/client/quests" className={buttonClass("secondary", "md", "self-start")}>ไปหน้าภารกิจ</Link>
        </Panel>
      ) : !player?.playing ? (
        <Panel className="flex flex-col gap-3 p-5 text-[15px]">
          <p className="flex items-center gap-2 text-lg font-semibold"><MapPin size={20} aria-hidden />{gym!.name}</p>
          <p>เปิดภารกิจก่อน แล้วเช็คอินครั้งแรกได้เลย (ตั้งชื่อเล่นสำหรับกระดาน ไม่แสดงชื่อจริง)</p>
          <form action={startQuests} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="back" value={here} />
            <Label>ชื่อเล่น<Input name="nickname" required minLength={2} maxLength={20} defaultValue={player?.nickname ?? ""} className="w-48" /></Label>
            <SubmitButton>เปิดภารกิจ</SubmitButton>
          </form>
        </Panel>
      ) : (
        <Panel className="flex flex-col gap-4 p-5 text-[15px]">
          <p className="flex items-center gap-2 text-xl font-semibold"><MapPin size={22} className="text-brand" aria-hidden />{gym!.name}</p>
          {gym!.area && <p className="text-muted">{gym!.area}</p>}
          <form action={qrCheckin}>
            <input type="hidden" name="token" value={token} />
            <SubmitButton className="w-full" size="lg">เช็คอิน</SubmitButton>
          </form>
          <p className="text-xs text-muted">นับวันละครั้งต่อยิม · การเช็คอินไม่ใช่บัตรเข้ายิม</p>
        </Panel>
      )}
    </div>
  );
}
