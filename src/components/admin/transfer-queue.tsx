import { FileText } from "lucide-react";
import type { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { transferAccount, transferCode } from "@/lib/payments/transfer";
import { adminReviewTransfer } from "@/actions/transfer";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";

const KIND: Record<string, string> = { payment: "แพ็กเกจออนไลน์", gym: "ยิม", pack: "แพ็กเทรนที่ยิม", ad: "โฆษณา" };

/**
 * Slips waiting for the admin (bank-transfer mode): check the money arrived in the company account (bank app),
 * then confirm — the package / pass / pack / ad switches on as a gateway payment would — or send it back with a reason.
 */
export async function TransferQueue({ db }: { db: ReturnType<typeof createAdminClient> }) {
  const { data, error } = await db
    .from("transfer_reports")
    .select("id, kind, ref_id, payer_id, amount_satang, slip_path, note, created_at")
    .eq("status", "waiting")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) return null; // before the bank_transfer migration
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.payer_id as string))];
  const [{ data: people }, slips] = await Promise.all([
    ids.length ? db.from("profiles").select("id, full_name, phone").in("id", ids) : Promise.resolve({ data: [] as { id: string; full_name: string; phone: string | null }[] }),
    Promise.all(rows.map((r) => db.storage.from("payment-slips").createSignedUrl(r.slip_path as string, 3600).then((s) => s.data?.signedUrl ?? null))),
  ]);
  const who = new Map((people ?? []).map((p) => [p.id as string, p as { full_name: string; phone: string | null }]));
  const acc = transferAccount();

  return (
    <Panel id="transfers">
      <PanelHeader title={<span className="flex items-center gap-2">รอยืนยันการโอน {rows.length > 0 && <Badge tone="yellow">{rows.length}</Badge>}</span>} />
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">ไม่มีสลิปรอตรวจ · ลูกค้าโอนเข้า {acc.bank} {acc.number}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r, i) => {
            const p = who.get(r.payer_id as string);
            const url = slips[i];
            const pdf = /\.pdf$/i.test(r.slip_path as string);
            return (
              <li key={r.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row">
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="shrink-0 self-start" aria-label="เปิดสลิปขนาดเต็ม">
                    {pdf ? (
                      <span className="grid size-28 place-items-center rounded-xl border border-line bg-surface-2 text-muted"><FileText size={28} aria-hidden /><span className="text-xs">PDF</span></span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage
                      <img src={url} alt={`สลิปของ ${p?.full_name ?? "ลูกค้า"}`} className="h-36 w-28 rounded-xl border border-line object-cover" />
                    )}
                  </a>
                ) : (
                  <span className="grid h-36 w-28 shrink-0 place-items-center rounded-xl border border-dashed border-line text-xs text-muted">ไม่พบไฟล์</span>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="num text-xl font-bold">{formatTHB(r.amount_satang as number, { decimals: true })}</span>
                    <Badge tone="blue">{KIND[r.kind as string] ?? r.kind}</Badge>
                    <span className="num text-sm text-muted">อ้างอิง {transferCode(r.ref_id as string)}</span>
                  </div>
                  <p className="text-sm">
                    {p?.full_name ?? "-"}{p?.phone ? ` · ${p.phone}` : ""} · <span className="text-muted">แจ้งเมื่อ {formatDateTime(r.created_at as string)}</span>
                  </p>
                  {r.note && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm">“{r.note as string}”</p>}
                  <div className="flex flex-wrap items-start gap-2">
                    <form action={adminReviewTransfer}>
                      <input type="hidden" name="report_id" value={r.id as string} />
                      <input type="hidden" name="outcome" value="confirm" />
                      <input type="hidden" name="back" value="/admin/payments" />
                      <ConfirmButton message={`เช็กในแอปธนาคารแล้วว่าได้รับ ${formatTHB(r.amount_satang as number, { decimals: true })} จาก ${p?.full_name ?? "ลูกค้า"}? ระบบจะเปิดใช้งานให้ทันที`} className="inline-flex h-10 items-center rounded-full bg-green px-4 text-sm font-semibold text-on-accent hover:brightness-110">
                        ได้รับเงินแล้ว · ยืนยัน
                      </ConfirmButton>
                    </form>
                    <details className="group">
                      <summary className="inline-flex h-10 cursor-pointer list-none items-center rounded-full border border-line px-4 text-sm font-medium text-red">ยังไม่เจอยอด</summary>
                      <form action={adminReviewTransfer} className="mt-2 flex w-full max-w-sm flex-col gap-2">
                        <input type="hidden" name="report_id" value={r.id as string} />
                        <input type="hidden" name="outcome" value="reject" />
                        <input type="hidden" name="back" value="/admin/payments" />
                        <input name="note" required maxLength={300} placeholder="เหตุผล เช่น ยอดไม่ตรง / สลิปไม่ชัด" aria-label="เหตุผลที่ยังยืนยันไม่ได้" className="h-10 rounded-[12px] border border-line bg-surface px-3 text-[16px]" />
                        <SubmitButton size="sm" variant="danger" pendingText="กำลังส่ง…">ส่งกลับให้ลูกค้าส่งสลิปใหม่</SubmitButton>
                      </form>
                    </details>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
