import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { adminMarkRefunded } from "@/actions/admin";
import { AdminNotice } from "@/components/admin/notice";
import { PayBadge } from "@/components/admin/pay-badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { PageHeader, Panel } from "@/components/ui/misc";
import { OtherSales } from "@/components/admin/other-sales";
import { TransferQueue } from "@/components/admin/transfer-queue";

const CHANNELS = [{ v: "", label: "โค้ชออนไลน์" }, { v: "packs", label: "แพ็กเทรนที่ยิม" }, { v: "gym", label: "ยิม" }, { v: "ads", label: "โฆษณา" }] as const;

export const metadata = { title: "การชำระเงิน" };

const STATUS = [
  { v: "", label: "ทั้งหมด" }, { v: "succeeded", label: "สำเร็จ" }, { v: "pending", label: "รอชำระ" }, { v: "failed", label: "ไม่สำเร็จ" }, { v: "refunded", label: "คืนเงินแล้ว" },
];
type Row = {
  id: string; amount_satang: number; status: string; provider: string; created_at: string; paid_at: string | null; fee_pct: number | null;
  client: { id: string; full_name: string } | null; trainer: { id: string; full_name: string } | null;
  subscription: { upgrade_of: string | null; package: { name: string } | null } | null;
};

export default async function AdminPayments({ searchParams }: { searchParams: Promise<{ status?: string; ok?: string; error?: string; ch?: string }> }) {
  const sp = await searchParams;
  const status = STATUS.some((s) => s.v === sp.status) ? sp.status || null : null;
  const ch = CHANNELS.some((c) => c.v === sp.ch) ? (sp.ch as "" | "packs" | "gym" | "ads") : "";
  const { db } = await requireAdmin();
  const tabs = (
    <nav aria-label="ช่องทาง" className="flex gap-1 overflow-x-auto rounded-[14px] bg-surface-2 p-1">
      {CHANNELS.map((c) => <Link key={c.v} href={c.v ? `/admin/payments?ch=${c.v}` : "/admin/payments"} aria-current={ch === c.v ? "page" : undefined} className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${ch === c.v ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{c.label}</Link>)}
    </nav>
  );
  const statusNav = (
    <nav aria-label="สถานะ" className="flex flex-wrap gap-1.5">
      {STATUS.map((s) => (
        <Link key={s.v} href={`/admin/payments?${new URLSearchParams({ ...(ch ? { ch } : {}), ...(s.v ? { status: s.v } : {}) })}`} aria-current={(status ?? "") === s.v ? "true" : undefined}
          className={`rounded-full border px-3 py-1 text-sm ${(status ?? "") === s.v ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}>{s.label}</Link>
      ))}
    </nav>
  );
  if (ch) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="การชำระเงิน" description="100 รายการล่าสุดของช่องทางนี้ · ยอดรวมรายเดือนดูที่ รายได้" />
        {tabs}
        {ch !== "ads" && statusNav}
        <OtherSales db={db} ch={ch} status={status} />
      </div>
    );
  }
  let q = db
    .from("payments")
    .select("id, amount_satang, status, provider, created_at, paid_at, fee_pct, client:profiles!payments_client_id_fkey(id, full_name), trainer:profiles!payments_trainer_id_fkey(id, full_name), subscription:subscriptions(upgrade_of, package:packages(name))")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status) q = q.eq("status", status);
  const { data } = await q;
  const rows = (data ?? []).map((r) => ({ ...r, client: one(r.client), trainer: one(r.trainer), subscription: one(r.subscription) })) as unknown as Row[];
  const succeeded = rows.filter((r) => r.status === "succeeded");
  const gross = succeeded.reduce((a, r) => a + r.amount_satang, 0);
  const fee = succeeded.reduce((a, r) => a + Math.round((r.amount_satang * (r.fee_pct ?? 20)) / 100), 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="การชำระเงิน" description={`100 รายการล่าสุด · สำเร็จรวม ${formatTHB(gross)} · ค่าธรรมเนียมแพลตฟอร์ม ${formatTHB(fee)}`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <TransferQueue db={db} />
      {tabs}
      {statusNav}
      <Panel>
        {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีรายการ</p> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[54rem] text-[15px]">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-2.5 font-normal">วันที่</th><th className="px-2 py-2.5 font-normal">ลูกค้า</th><th className="px-2 py-2.5 font-normal">เทรนเนอร์</th>
                  <th className="px-2 py-2.5 font-normal">แพ็กเกจ</th><th className="px-2 py-2.5 text-right font-normal">ยอด</th><th className="px-2 py-2.5 text-right font-normal">ค่าธรรมเนียม</th>
                  <th className="px-2 py-2.5 font-normal">สถานะ</th><th className="px-4 py-2.5 font-normal"><span className="sr-only">จัดการ</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 text-sm text-muted">{formatDateTime(r.created_at)}</td>
                    <td className="px-2 py-2.5">{r.client ? <Link href={`/admin/users/${r.client.id}`} className="hover:underline">{r.client.full_name}</Link> : "-"}</td>
                    <td className="px-2 py-2.5 text-sm">{r.trainer ? <Link href={`/admin/users/${r.trainer.id}`} className="hover:underline">{r.trainer.full_name}</Link> : "-"}</td>
                    <td className="px-2 py-2.5 text-sm">{r.subscription?.upgrade_of ? `อัปเกรด → ${r.subscription.package?.name ?? ""}` : r.subscription?.package?.name ?? "-"}</td>
                    <td className="num px-2 py-2.5 text-right font-medium">{formatTHB(r.amount_satang)}</td>
                    <td className="num px-2 py-2.5 text-right text-sm text-muted">{r.status === "succeeded" ? `${r.fee_pct ?? 20}%` : "-"}</td>
                    <td className="px-2 py-2.5"><PayBadge status={r.status} /></td>
                    <td className="px-4 py-2.5 text-right">
                      {r.status === "succeeded" && (
                        <form action={adminMarkRefunded} className="inline">
                          <input type="hidden" name="payment_id" value={r.id} />
                          <input type="hidden" name="back" value="/admin/payments" />
                          <input type="hidden" name="end_package" value="on" />
                          <ConfirmButton message={`บันทึกว่าคืนเงิน ${formatTHB(r.amount_satang)} ให้ ${r.client?.full_name ?? "ลูกค้า"} แล้ว? คืนเงินจริงที่ dashboard ของ gateway ก่อน แพ็กเกจของรายการนี้จะจบทันที และยอดไม่นับเป็นรายได้ของโค้ช`} className="text-sm font-medium text-red">บันทึกคืนเงิน</ConfirmButton>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted">การคืนเงินจริงทำที่ dashboard ของผู้ให้บริการชำระเงิน หรือโอนคืนจากบัญชีบริษัท (โหมดโอนเงิน) แล้วกด “บันทึกคืนเงิน” ที่นี่เพื่อให้ยอดของโค้ชและสิทธิ์ของลูกค้าถูกต้อง</p>
    </div>
  );
}
