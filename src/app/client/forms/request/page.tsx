import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { one } from "@/lib/one";
import { requestReceipt } from "@/actions/paperwork";
import { AdminNotice } from "@/components/admin/notice";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Input, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ขอใบเสร็จ/ใบกำกับภาษี" };
const sel = "h-11 w-full rounded-[14px] border border-line bg-surface px-3.5 text-[15px]";

/** the client asks one of their trainers for a receipt / tax invoice, with their own buyer details (README 6.71) */
export default async function RequestReceiptPage({ searchParams }: { searchParams: Promise<{ error?: string; trainer?: string; what?: string; amount?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const db = createAdminClient();
  type T = { id: string; full_name: string } | { id: string; full_name: string }[] | null;
  const [rels, packs, own, last] = await Promise.all([
    db.from("coaching_relationships").select("trainer:profiles!coaching_relationships_trainer_id_fkey(id, full_name)").eq("client_id", me.id).limit(20),
    db.from("session_packs").select("trainer:profiles!session_packs_trainer_id_fkey(id, full_name)").eq("client_id", me.id).eq("status", "paid").limit(50),
    db.from("own_packs").select("trainer:profiles!own_packs_trainer_id_fkey(id, full_name)").eq("client_id", me.id).limit(50),
    db.from("receipt_requests").select("buyer_name, buyer_address, buyer_tax_id, buyer_branch").eq("client_id", me.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const trainers = new Map<string, string>();
  for (const r of [...(rels.data ?? []), ...(packs.data ?? []), ...(own.error ? [] : own.data ?? [])] as { trainer: T }[]) { const t = one(r.trainer); if (t) trainers.set(t.id, t.full_name || "เทรนเนอร์"); }
  const prev = (last.error ? null : last.data) as { buyer_name: string; buyer_address: string | null; buyer_tax_id: string | null; buyer_branch: string | null } | null;
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <Link href="/client/forms" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> เอกสารจากเทรนเนอร์</Link>
      <PageHeader title="ขอใบเสร็จ/ใบกำกับภาษี" description="กรอกข้อมูลผู้ซื้อของคุณ ส่งให้เทรนเนอร์ออกเอกสาร เสร็จแล้วดาวน์โหลด PDF ได้ในแอป" />
      <AdminNotice error={sp.error} />
      {trainers.size === 0 ? <EmptyState title="ยังไม่มีเทรนเนอร์ที่ขอเอกสารได้" body="ขอได้กับเทรนเนอร์ที่คุณเทรนด้วย" /> : (
        <form action={requestReceipt} className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">เทรนเนอร์<select name="trainer_id" defaultValue={sp.trainer && trainers.has(sp.trainer) ? sp.trainer : undefined} className={sel}>{[...trainers].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">ต้องการ<select name="doc_type" className={sel}><option value="tax_invoice">ใบกำกับภาษี (ใบเสร็จรับเงิน/ใบกำกับภาษี)</option><option value="receipt">ใบเสร็จรับเงิน</option></select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อผู้ซื้อ / ชื่อบริษัท<Input name="buyer_name" required maxLength={160} defaultValue={prev?.buyer_name ?? me.full_name ?? ""} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">ที่อยู่ (จำเป็นสำหรับใบกำกับภาษี)<Textarea name="buyer_address" rows={2} maxLength={400} defaultValue={prev?.buyer_address ?? ""} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">เลขประจำตัวผู้เสียภาษี<Input name="buyer_tax_id" inputMode="numeric" maxLength={17} placeholder="13 หลัก" defaultValue={prev?.buyer_tax_id ?? ""} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">สาขา (ถ้ามี)<Input name="buyer_branch" maxLength={40} placeholder="สำนักงานใหญ่" defaultValue={prev?.buyer_branch ?? ""} /></label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">สำหรับรายการ<Input name="what" required maxLength={200} defaultValue={sp.what?.slice(0, 200)} placeholder="เช่น แพ็กเทรน 10 ครั้ง เดือน ธ.ค." /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">จำนวนเงิน (บาท, ถ้าจำได้)<Input name="amount" inputMode="decimal" defaultValue={/^\d{1,7}(\.\d{1,2})?$/.test(sp.amount ?? "") ? sp.amount : undefined} className="num" /></label>
          <SubmitButton size="lg" className="w-full">ส่งคำขอ</SubmitButton>
          <p className="text-xs text-muted">ข้อมูลนี้ส่งถึงเทรนเนอร์คนที่เลือกเท่านั้น ใช้ออกเอกสารให้คุณ</p>
        </form>
      )}
    </div>
  );
}
