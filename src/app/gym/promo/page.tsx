import { notFound } from "next/navigation";
import { requireGymStaff } from "@/lib/gym-data";
import { getSwitches } from "@/lib/switches";
import { confirmReturnedAds } from "@/lib/payments/ads";
import { PromoManager } from "@/components/promo/manager";
import { AdminNotice } from "@/components/admin/notice";
import { ReturnNotice } from "@/components/gyms/return-notice";
import { PageHeader } from "@/components/ui/misc";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "โปรโมท" };

export default async function GymPromoPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; status?: string }> }) {
  const { me, gym } = await requireGymStaff({ owner: true });
  if (!(await getSwitches()).ads) notFound();
  const sp = await searchParams;
  const waiting = sp.status === "success" ? await confirmReturnedAds(me.id) : false;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="โปรโมท" description={`หาลูกค้าใหม่ให้${gym.name}: เข้าร่วมแคมเปญลดราคา หรือซื้อโฆษณาขึ้นหน้าแรกลูกค้า (หน้าอื่นไม่มีโฆษณา)`} />
      <ReturnNotice status={sp.status} waiting={waiting} done="ชำระเงินสำเร็จ โฆษณาเริ่มแสดงแล้ว" />
      <WaitingTransfers userId={me.id} kinds={["ad"]} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <PromoManager as="gym" userId={me.id} ownerId={gym.id} ownerName={gym.name} />
    </div>
  );
}
