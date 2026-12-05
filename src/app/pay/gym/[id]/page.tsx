import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mockAllowed } from "@/lib/payments";
import { formatTHB } from "@/lib/format";
import { simulateGymPayment } from "@/actions/gym";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ชำระเงิน (ทดสอบ)" };

/** the mock gateway's page for a gym order — test mode only (PAYMENT_PROVIDER=mock and mock allowed) */
export default async function MockGymPayPage({ params }: { params: Promise<{ id: string }> }) {
  if (!mockAllowed()) notFound();
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: o } = await createAdminClient().from("gym_orders").select("id, buyer_id, name, price_satang, status, provider, gym:gyms(name)").eq("id", id).maybeSingle();
  if (!o || o.buyer_id !== me.id || o.provider !== "mock") notFound();
  const gym = (Array.isArray(o.gym) ? o.gym[0] : o.gym) as { name: string } | null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">หน้าชำระเงินจำลอง (โหมดทดสอบ) ไม่มีการตัดเงินจริง</p>
      <h1 className="text-xl font-semibold">{gym?.name}</h1>
      <p className="text-[15px]">{o.name} · <span className="num font-semibold">{formatTHB(o.price_satang)}</span></p>
      {o.status !== "pending" ? (
        <p className="text-muted">รายการนี้{o.status === "paid" ? "จ่ายแล้ว" : "ปิดแล้ว"}</p>
      ) : (
        <div className="flex gap-2">
          <form action={simulateGymPayment}><input type="hidden" name="order_id" value={o.id} /><input type="hidden" name="outcome" value="success" /><SubmitButton>จ่ายสำเร็จ</SubmitButton></form>
          <form action={simulateGymPayment}><input type="hidden" name="order_id" value={o.id} /><input type="hidden" name="outcome" value="fail" /><SubmitButton variant="secondary">ไม่สำเร็จ</SubmitButton></form>
        </div>
      )}
    </main>
  );
}
