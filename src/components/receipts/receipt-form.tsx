"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { issueReceipt } from "@/actions/paperwork";
import { bahtText, receiptTotals } from "@/lib/trainer-receipt";
import { formatTHB } from "@/lib/format";
import { Input, Label, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { SellerSign } from "@/components/receipts/seller-sign";

type Row = { desc: string; qty: string; price: string };
const sel = "h-10 w-full rounded-md border border-line bg-surface px-3 text-[15px]";

/** issue a receipt / tax invoice: pick the client (fills the name), the items, VAT if registered; totals live (README 6.67) */
export function ReceiptForm({ clients, vat, today, minDate, initial, savedSign }: { clients: { id: string; name: string }[]; vat: boolean; today: string; minDate: string; savedSign?: string | null; initial?: { buyer?: string; desc?: string; price?: string; client?: string; pack?: string; address?: string; taxId?: string; branch?: string; docType?: "receipt" | "tax_invoice"; req?: string } }) {
  const [rows, setRows] = useState<Row[]>([{ desc: initial?.desc ?? "", qty: "1", price: initial?.price ?? "" }]);
  const [buyer, setBuyer] = useState(initial?.buyer ?? "");
  const [included, setIncluded] = useState(true);
  const [docType, setDocType] = useState<"receipt" | "tax_invoice">(vat && initial?.docType !== "receipt" ? "tax_invoice" : "receipt");
  const items = rows.map((r) => ({ desc: r.desc, qty: Number(r.qty) || 0, unit_satang: Math.round((Number(r.price.replace(/,/g, "")) || 0) * 100) })).filter((i) => i.qty > 0 && i.unit_satang > 0);
  const t = receiptTotals(items, { vat, vatIncluded: included });
  const set = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  return (
    <form action={issueReceipt} className="flex flex-col gap-5">
      {initial?.pack && <input type="hidden" name="own_pack_id" value={initial.pack} />}
      {initial?.req && <input type="hidden" name="request_id" value={initial.req} />}
      <section className="grid gap-4 rounded-[14px] border border-line bg-surface p-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">ประเภทเอกสาร
          <select name="doc_type" value={docType} onChange={(e) => setDocType(e.target.value as typeof docType)} className={sel}>
            <option value="receipt">ใบเสร็จรับเงิน</option>
            {vat && <option value="tax_invoice">ใบเสร็จรับเงิน/ใบกำกับภาษี</option>}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">วันที่<Input type="date" name="issued_on" defaultValue={today} min={minDate} max={today} required /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">ลูกค้า (ถ้าเลือก ลูกค้าจะเห็นใบนี้ในแอป)
          <select name="client_id" defaultValue={clients.some((c) => c.id === initial?.client) ? initial?.client : ""} onChange={(e) => { const c = clients.find((x) => x.id === e.target.value); if (c) setBuyer(c.name); }} className={sel}>
            <option value="">ไม่ระบุ (ผู้ซื้อนอกแอป)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อผู้ซื้อ (ตามที่จะพิมพ์)<Input name="buyer_name" value={buyer} onChange={(e) => setBuyer(e.target.value)} required maxLength={160} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">เลขประจำตัวผู้เสียภาษีผู้ซื้อ {docType === "tax_invoice" ? "" : "(ถ้ามี)"}<Input name="buyer_tax_id" inputMode="numeric" maxLength={17} placeholder="13 หลัก" defaultValue={initial?.taxId} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">ที่อยู่ผู้ซื้อ {docType === "tax_invoice" ? "(จำเป็นสำหรับใบกำกับภาษี)" : "(ถ้ามี)"}<Textarea name="buyer_address" rows={2} maxLength={400} required={docType === "tax_invoice"} defaultValue={initial?.address} /></label>
        {docType === "tax_invoice" && <label className="flex flex-col gap-1.5 text-sm font-medium">สาขาผู้ซื้อ (ถ้าเป็นนิติบุคคล)<Input name="buyer_branch" maxLength={40} placeholder="สำนักงานใหญ่ / 00001" defaultValue={initial?.branch} /></label>}
      </section>

      <section className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
        <h2 className="font-semibold">รายการ</h2>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_4.5rem_7.5rem] items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted">{i === 0 ? "รายละเอียด" : <span className="sr-only">รายละเอียด</span>}<Input name={`desc_${i}`} value={r.desc} onChange={(e) => set(i, "desc", e.target.value)} maxLength={200} placeholder="เช่น ค่าเทรนส่วนตัว 10 ครั้ง" required={i === 0} /></label>
            <label className="flex flex-col gap-1 text-xs text-muted">{i === 0 ? "จำนวน" : <span className="sr-only">จำนวน</span>}<Input name={`qty_${i}`} value={r.qty} onChange={(e) => set(i, "qty", e.target.value)} inputMode="decimal" className="num" /></label>
            <label className="flex flex-col gap-1 text-xs text-muted">{i === 0 ? "ราคาต่อหน่วย (บาท)" : <span className="sr-only">ราคาต่อหน่วย</span>}<Input name={`price_${i}`} value={r.price} onChange={(e) => set(i, "price", e.target.value)} inputMode="decimal" className="num" required={i === 0} /></label>
          </div>
        ))}
        {rows.length < 20 && <button type="button" onClick={() => setRows((rs) => [...rs, { desc: "", qty: "1", price: "" }])} className="inline-flex items-center gap-1 self-start text-sm font-medium text-brand-ink"><Plus size={16} aria-hidden /> เพิ่มรายการ</button>}
        {vat && (
          <div className="flex flex-wrap gap-4 border-t border-line pt-3 text-[15px]">
            <label className="inline-flex items-center gap-2"><input type="radio" name="vat_included" value="included" checked={included} onChange={() => setIncluded(true)} className="accent-[var(--brand)]" /> ราคารวม VAT แล้ว</label>
            <label className="inline-flex items-center gap-2"><input type="radio" name="vat_included" value="excluded" checked={!included} onChange={() => setIncluded(false)} className="accent-[var(--brand)]" /> ราคายังไม่รวม VAT (บวก 7%)</label>
          </div>
        )}
        <dl className="num ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-line pt-3 text-[15px]">
          {vat && <><dt className="text-muted">มูลค่าก่อนภาษี</dt><dd className="text-right">{formatTHB(t.subtotal, { decimals: true })}</dd><dt className="text-muted">ภาษีมูลค่าเพิ่ม 7%</dt><dd className="text-right">{formatTHB(t.vat, { decimals: true })}</dd></>}
          <dt className="font-semibold">รวมทั้งสิ้น</dt><dd className="text-right font-semibold">{formatTHB(t.total, { decimals: true })}</dd>
          <dd className="col-span-2 text-right text-xs text-muted">({bahtText(t.total)})</dd>
        </dl>
      </section>

      <section className="grid gap-4 rounded-[14px] border border-line bg-surface p-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">ชำระโดย
          <select name="paid_by" defaultValue="transfer" className={sel}>
            <option value="transfer">โอนเงิน/พร้อมเพย์</option><option value="cash">เงินสด</option><option value="card">บัตร</option><option value="app">ชำระผ่านแอปฟิตเป้า</option><option value="other">อื่นๆ</option>
          </select>
        </label>
        <Label className="flex flex-col gap-1.5">หมายเหตุ (ถ้ามี)<Input name="note" maxLength={300} /></Label>
      </section>
      <SellerSign saved={savedSign} />
      <SubmitButton size="lg" className="w-full sm:w-auto sm:self-end">ออกเอกสาร</SubmitButton>
      <p className="text-xs text-muted">ออกแล้วแก้ไม่ได้ ถ้าผิดให้ยกเลิกแล้วออกใบใหม่ (เลขที่เรียงต่อกันไม่ข้าม) ยอดที่ลูกค้าจ่ายผ่านแอป ฟิตเป้าออกใบเสร็จให้ลูกค้าแล้ว ใช้ใบนี้เมื่อลูกค้าขอเอกสารในนามคุณ หรือสำหรับรายรับนอกแอป</p>
    </form>
  );
}
