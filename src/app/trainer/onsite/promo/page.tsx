import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { confirmReturnedAds } from "@/lib/payments/ads";
import { PromoManager } from "@/components/promo/manager";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { AdminNotice } from "@/components/admin/notice";
import { ReturnNotice } from "@/components/gyms/return-notice";
import { PageHeader } from "@/components/ui/misc";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "โปรโมท" };

export default async function TrainerPromoPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; status?: string }> }) {
  const me = await requireRole("trainer");
  const sw = await getSwitches();
  if (!sw.onsite || !sw.ads) notFound();
  const sp = await searchParams;
  const waiting = sp.status === "success" ? await confirmReturnedAds(me.id) : false;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เทรนที่ยิม" description="หาลูกค้าใหม่: เข้าร่วมแคมเปญลดราคาแพ็กเทรน หรือซื้อโฆษณาขึ้นหน้าแรกลูกค้า (หน้าอื่นไม่มีโฆษณา)" />
      <OnsiteTabs here="/trainer/onsite/promo" />
      <ReturnNotice status={sp.status} waiting={waiting} done="ชำระเงินสำเร็จ โฆษณาเริ่มแสดงแล้ว" />
      <WaitingTransfers userId={me.id} kinds={["ad"]} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <PromoManager as="trainer" userId={me.id} ownerId={me.id} ownerName={me.full_name || "เทรนเนอร์"} />
    </div>
  );
}
