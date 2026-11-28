import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import { siteUrl } from "@/lib/env";
import { checkinToken } from "@/lib/checkin-token";
import { QrSvg } from "@/components/onsite/qr";
import { AutoRefresh } from "@/components/quests/auto-refresh";

export const metadata = { title: "จอเช็คอิน" };
export const dynamic = "force-dynamic";

/** the tablet on the counter: clients scan this with the phone camera to check in (changes every minute) */
export default async function GymCheckinScreen() {
  const { gym } = await requireGymStaff();
  if (!(await getSwitches()).quests) notFound();
  const { data } = await createAdminClient().from("gyms").select("checkin_secret").eq("id", gym.id).single();
  const url = `${siteUrl().replace(/\/$/, "")}/client/quests/in/${checkinToken(gym.id, data!.checkin_secret as string)}`;
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 text-center">
      <AutoRefresh seconds={20} />
      <Link href="/gym/quests" className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-brand-ink print:hidden"><ArrowLeft size={16} aria-hidden /> ภารกิจ</Link>
      <p className="text-2xl font-semibold md:text-3xl">เช็คอินภารกิจฟิตเป้า</p>
      <QrSvg text={url} label={`QR เช็คอินที่${gym.name}`} className="size-72 md:size-96" />
      <p className="text-lg">{gym.name}</p>
      <p className="max-w-md text-[15px] text-muted">เปิดกล้องมือถือแล้วสแกน กดยืนยันในแอปฟิตเป้า · QR เปลี่ยนทุกนาที ถ่ายรูปไปใช้ทีหลังไม่ได้ · การเช็คอินไม่ใช่บัตรเข้ายิม</p>
    </div>
  );
}
