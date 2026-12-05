import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, todayISO } from "@/lib/dates";
import { loadFormContext } from "@/lib/trainer-tools-data";
import { AdminNotice } from "@/components/admin/notice";
import { ReceiptForm } from "@/components/receipts/receipt-form";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "ออกใบเสร็จ" };

export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; buyer?: string; desc?: string; price?: string; client?: string; pack?: string; req?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const { data, error } = await (await createClient()).from("trainer_tax_profiles").select("legal_name, vat_registered").eq("trainer_id", me.id).maybeSingle();
  // the saved "ผู้รับเงิน" signature (README 6.72; null before that migration runs)
  const { data: signRow } = await (await createClient()).from("trainer_tax_profiles").select("sign_strokes").eq("trainer_id", me.id).maybeSingle();
  const savedSign = (signRow as { sign_strokes?: string | null } | null)?.sign_strokes ?? null;
  if (!error && !data) redirect("/trainer/receipts/settings");
  const { clients } = await loadFormContext(me);
  // issuing for a client's request (README 6.71): their buyer details come filled in
  const { data: rq } = /^[0-9a-f-]{36}$/i.test(sp.req ?? "") ? await (await createClient()).from("receipt_requests").select("id, client_id, doc_type, buyer_name, buyer_address, buyer_tax_id, buyer_branch, what, amount_satang, status").eq("id", sp.req!).eq("trainer_id", me.id).eq("status", "pending").maybeSingle() : { data: null };
  const today = todayISO();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/trainer/receipts" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> ใบเสร็จ</Link>
      <PageHeader title="ออกใบเสร็จ" description={data ? `ผู้ออก: ${data.legal_name}${data.vat_registered ? " · จด VAT" : ""}` : undefined} action={<Link href="/trainer/receipts/settings" className="text-sm font-medium text-brand-ink">แก้ข้อมูลผู้ออก</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error ?? (error ? "ระบบใบเสร็จยังไม่พร้อม (แอดมินต้องรันไฟล์ SQL 20261219000000_trainer_paperwork.sql ก่อน)" : undefined)} />
      {rq && <p className="rounded-[10px] bg-brand-soft px-4 py-3 text-sm text-brand-ink">ออกตามคำขอของลูกค้า · ข้อมูลผู้ซื้อกรอกมาให้แล้ว ตรวจรายการและราคาแล้วกดออกเอกสาร{rq.doc_type === "tax_invoice" && !data?.vat_registered ? " · คุณยังไม่ได้จด VAT ออกได้เฉพาะใบเสร็จรับเงิน (หรือแจ้งลูกค้าว่าออกไม่ได้ที่หน้าใบเสร็จ)" : ""}</p>}
      {data && <ReceiptForm savedSign={savedSign} clients={clients} vat={!!data.vat_registered} today={today} minDate={addDays(today, -30)} initial={rq ? { req: rq.id as string, client: rq.client_id as string, buyer: rq.buyer_name as string, address: (rq.buyer_address as string) ?? undefined, taxId: (rq.buyer_tax_id as string) ?? undefined, branch: (rq.buyer_branch as string) ?? undefined, docType: rq.doc_type as "receipt" | "tax_invoice", desc: rq.what as string, price: rq.amount_satang ? String(Number(rq.amount_satang) / 100) : undefined } : { buyer: sp.buyer?.slice(0, 160), desc: sp.desc?.slice(0, 200), price: /^\d+(\.\d{1,2})?$/.test(sp.price ?? "") ? sp.price : undefined, client: sp.client, pack: /^[0-9a-f-]{36}$/i.test(sp.pack ?? "") ? sp.pack : undefined }} />}
    </div>
  );
}
