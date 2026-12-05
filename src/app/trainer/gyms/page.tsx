import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { myGymOrders, partnerGyms } from "@/lib/gym-data";
import { confirmReturnedGymOrders } from "@/lib/payments/gym-orders";
import { GymList } from "@/components/gyms/gym-list";
import { PassList } from "@/components/gyms/pass-list";
import { ReturnNotice } from "@/components/gyms/return-notice";
import { PageHeader } from "@/components/ui/misc";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "ยิม" };

export default async function TrainerGymsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const waiting = sp.status === "success" ? await confirmReturnedGymOrders(me.id) : false;
  const [orders, sw] = await Promise.all([myGymOrders(me.id), getSwitches()]);
  if (!sw.gyms && orders.length === 0) notFound();
  const gyms = sw.gyms ? await partnerGyms() : [];
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ยิม" description="ยิมพาร์ทเนอร์แต่ละที่ตั้งกติกาเทรนเนอร์ข้างนอกเอง: (ก) สมาชิกใช้ได้ (ข) ต้องมีบัตรเทรนเนอร์รายเดือน (ค) ไม่รับ" />
      <ReturnNotice status={sp.status} waiting={waiting} />
      <WaitingTransfers userId={me.id} kinds={["gym_order"]} />
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">บัตรของฉัน</h2>
        <PassList orders={orders} />
      </section>
      {sw.gyms && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">ยิมพาร์ทเนอร์</h2>
          <GymList gyms={gyms} base="/trainer/gyms" showPolicy />
        </section>
      )}
    </div>
  );
}
