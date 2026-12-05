import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { myGymOrders } from "@/lib/gym-data";
import { confirmReturnedGymOrders } from "@/lib/payments/gym-orders";
import { PassList } from "@/components/gyms/pass-list";
import { ReturnNotice } from "@/components/gyms/return-notice";
import { PageHeader } from "@/components/ui/misc";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "บัตรยิมของฉัน" };

// passes stay readable even if the admin turns gym partners off later (they were paid for)
export default async function ClientPassesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const waiting = sp.status === "success" ? await confirmReturnedGymOrders(me.id) : false;
  const [orders, sw] = await Promise.all([myGymOrders(me.id), getSwitches()]);
  return (
    <div className="flex flex-col gap-4">
      {sw.gyms && <Link href="/client/gyms" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ยิมพาร์ทเนอร์</Link>}
      <PageHeader title="บัตรยิมของฉัน" description="เปิดหน้านี้ที่เคาน์เตอร์ ให้พนักงานสแกน QR หรือบอกรหัส 8 ตัว" />
      <ReturnNotice status={sp.status} waiting={waiting} />
      <WaitingTransfers userId={me.id} kinds={["gym_order"]} />
      <PassList orders={orders} />
      <Link href="/client/wallet" className="text-sm font-medium text-brand-ink">ดูทุกอย่างที่ซื้อในกระเป๋าของฉัน (แพ็กเทรน แพ็กเกจออนไลน์ โค้ด)</Link>
    </div>
  );
}
