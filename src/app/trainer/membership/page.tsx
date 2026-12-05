import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { currentPlans, mySaas, myUsage, paidBefore } from "@/lib/trainer-v2-data";
import { AdminNotice } from "@/components/admin/notice";
import { MembershipView } from "@/components/membership/membership-view";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "สมาชิกเทรนเนอร์" };

/** สมาชิกเทรนเนอร์ V2 (README 6.68): only while the switch trainer_v2 is on (it's locked off until the policy is approved) */
export default async function MembershipPage({ searchParams }: { searchParams: Promise<{ term?: string; ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).trainer_v2) notFound();
  const sp = await searchParams;
  const [plans, usage, saas, paid] = await Promise.all([currentPlans(), myUsage(me.id), mySaas(me.id), paidBefore(me.id)]);
  if (!plans || !usage) notFound();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สมาชิกเทรนเนอร์" description="แพ็กของคุณ โควตาลูกค้า และการต่ออายุ แยกจากระดับโค้ช (ระดับโค้ชวัดจากผลงาน ซื้อไม่ได้)" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <MembershipView plans={plans} usage={usage} term={sp.term === "year" ? "year" : "month"} subs={saas.subs} invoices={saas.invoices} firstTime={!paid} />
    </div>
  );
}
