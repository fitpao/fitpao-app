import Link from "next/link";
import { declineReceiptRequest } from "@/actions/paperwork";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

/** clients asking this trainer for a receipt / tax invoice (README 6.71): issue (details filled in) or say why not */
export async function RequestList({ trainerId }: { trainerId: string }) {
  const { data, error } = await (await createClient()).from("receipt_requests")
    .select("id, doc_type, buyer_name, buyer_tax_id, what, amount_satang, created_at, client:profiles!receipt_requests_client_id_fkey(full_name)")
    .eq("trainer_id", trainerId).eq("status", "pending").order("created_at").limit(50);
  const rows = (error ? [] : data ?? []) as unknown as { id: string; doc_type: string; buyer_name: string; buyer_tax_id: string | null; what: string; amount_satang: number | null; created_at: string; client: { full_name: string } | { full_name: string }[] | null }[];
  if (!rows.length) return null;
  return (
    <Panel className="border-brand/40">
      <PanelHeader title={`คำขอจากลูกค้า (${rows.length})`} action={<span className="text-xs text-muted">ลูกค้ากรอกข้อมูลผู้ซื้อมาแล้ว</span>} />
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{one(r.client)?.full_name ?? "ลูกค้า"} ขอ{r.doc_type === "tax_invoice" ? "ใบกำกับภาษี" : "ใบเสร็จ"}</p>
                <p className="text-sm text-muted">{r.what}{r.amount_satang ? ` · ${formatTHB(Number(r.amount_satang))}` : ""}</p>
                <p className="num text-xs text-muted">{r.buyer_name}{r.buyer_tax_id ? ` · เลขผู้เสียภาษี ${r.buyer_tax_id}` : ""} · {formatDateTime(r.created_at)}</p>
              </div>
              <Link href={`/trainer/receipts/new?req=${r.id}`} className={buttonClass("primary", "sm")}>ออกให้</Link>
            </div>
            <form action={declineReceiptRequest} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="request_id" value={r.id} />
              <Input name="reason" required maxLength={200} placeholder="ออกให้ไม่ได้? บอกเหตุผล เช่น ยังไม่ได้จด VAT" className="min-w-0 flex-1" />
              <SubmitButton size="sm" variant="ghost">แจ้งลูกค้า</SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
