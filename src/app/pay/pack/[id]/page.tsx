import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mockAllowed } from "@/lib/payments";
import { formatTHB } from "@/lib/format";
import { simulatePackPayment } from "@/actions/onsite";
import { SubmitButton } from "@/components/ui/submit-button";
import { TransferPay } from "@/components/billing/transfer-pay";

export const metadata = { title: "ชำระเงิน" };

/** the mock gateway's page for an onsite pack — test mode only */
export default async function PackPayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: k } = await createAdminClient().from("session_packs").select("id, client_id, kind, sessions, total_satang, status, provider").eq("id", id).maybeSingle();
  if (!k || k.client_id !== me.id) notFound();
  const label = `แพ็กเทรนที่ยิม ${k.kind === "monthly" ? `เหมา ${k.sessions} เดือน` : `${k.sessions} ครั้ง`}`;
  if (k.provider === "transfer") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-5">
        <h1 className="text-xl font-semibold">ชำระเงิน</h1>
        <TransferPay kind="pack" refId={k.id} payerId={me.id} amountSatang={k.total_satang} title={label} open={k.status === "pending"} paid={k.status === "paid"} doneHref="/client/onsite" doneLabel="ไปที่เทรนที่ยิม" msg={(await searchParams).msg} />
      </main>
    );
  }
  if (k.provider !== "mock" || !mockAllowed()) notFound();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">หน้าชำระเงินจำลอง (โหมดทดสอบ) ไม่มีการตัดเงินจริง</p>
      <p className="text-[15px]">แพ็กเทรนที่ยิม {k.kind === "monthly" ? `เหมา ${k.sessions} เดือน` : `${k.sessions} ครั้ง`} · <span className="num font-semibold">{formatTHB(k.total_satang)}</span></p>
      {k.status !== "pending" ? <p className="text-muted">รายการนี้{k.status === "paid" ? "จ่ายแล้ว" : "ปิดแล้ว"}</p> : (
        <div className="flex gap-2">
          <form action={simulatePackPayment}><input type="hidden" name="pack_id" value={k.id} /><input type="hidden" name="outcome" value="success" /><SubmitButton>จ่ายสำเร็จ</SubmitButton></form>
          <form action={simulatePackPayment}><input type="hidden" name="pack_id" value={k.id} /><input type="hidden" name="outcome" value="fail" /><SubmitButton variant="secondary">ไม่สำเร็จ</SubmitButton></form>
        </div>
      )}
    </main>
  );
}
