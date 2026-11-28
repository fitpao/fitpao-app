import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mockAllowed } from "@/lib/payments";
import { formatTHB } from "@/lib/format";
import { simulateAdPayment } from "@/actions/promo";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ชำระเงิน (ทดสอบ)" };

/** the mock gateway's page for an ad — test mode only */
export default async function MockAdPayPage({ params }: { params: Promise<{ id: string }> }) {
  if (!mockAllowed()) notFound();
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: ad } = await createAdminClient().from("ads").select("id, created_by, headline, days, amount_satang, status, provider").eq("id", id).maybeSingle();
  if (!ad || ad.created_by !== me.id || ad.provider !== "mock") notFound();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">หน้าชำระเงินจำลอง (โหมดทดสอบ) ไม่มีการตัดเงินจริง</p>
      <h1 className="text-xl font-semibold">โฆษณา {ad.days} วัน</h1>
      <p className="text-[15px]">{ad.headline} · <span className="num font-semibold">{formatTHB(ad.amount_satang)}</span></p>
      {ad.status !== "approved" ? (
        <p className="text-muted">รายการนี้{ad.status === "active" ? "จ่ายแล้ว" : "ปิดแล้ว"}</p>
      ) : (
        <div className="flex gap-2">
          <form action={simulateAdPayment}><input type="hidden" name="ad_id" value={ad.id} /><input type="hidden" name="outcome" value="success" /><SubmitButton>จ่ายสำเร็จ</SubmitButton></form>
          <form action={simulateAdPayment}><input type="hidden" name="ad_id" value={ad.id} /><input type="hidden" name="outcome" value="fail" /><SubmitButton variant="secondary">ไม่สำเร็จ</SubmitButton></form>
        </div>
      )}
    </main>
  );
}
