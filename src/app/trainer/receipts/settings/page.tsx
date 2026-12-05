import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveTaxProfile } from "@/actions/paperwork";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ข้อมูลผู้ออกใบเสร็จ" };

/** who the trainer is on their receipts: name, address, tax ID, VAT (README 6.67) */
export default async function TaxProfilePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const { data } = await (await createClient()).from("trainer_tax_profiles").select("legal_name, address, tax_id, branch, vat_registered").eq("trainer_id", me.id).maybeSingle();
  const p = data as { legal_name: string; address: string; tax_id: string | null; branch: string | null; vat_registered: boolean } | null;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Link href="/trainer/receipts" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> ใบเสร็จ</Link>
      <PageHeader title="ข้อมูลผู้ออกใบเสร็จ" description="พิมพ์บนหัวใบเสร็จทุกใบ ใบที่ออกไปแล้วไม่เปลี่ยนตาม" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <form action={saveTaxProfile} className="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อ-นามสกุล หรือชื่อกิจการ<Input name="legal_name" defaultValue={p?.legal_name ?? me.full_name ?? ""} required maxLength={160} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">ที่อยู่<Textarea name="address" defaultValue={p?.address ?? ""} rows={3} required maxLength={400} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">เลขประจำตัวผู้เสียภาษี (ถ้ามี)<Input name="tax_id" defaultValue={p?.tax_id ?? ""} inputMode="numeric" maxLength={17} placeholder="13 หลัก" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">สาขา (ถ้ามี)<Input name="branch" defaultValue={p?.branch ?? ""} maxLength={40} placeholder="สำนักงานใหญ่" /></label>
        </div>
        <label className="inline-flex items-start gap-2 text-[15px]"><input type="checkbox" name="vat_registered" defaultChecked={p?.vat_registered ?? false} className="mt-1 size-4 accent-[var(--brand)]" /><span>จดทะเบียนภาษีมูลค่าเพิ่ม (VAT) แล้ว <span className="block text-sm text-muted">ติ๊กเฉพาะเมื่อจดแล้วจริง จึงออกใบกำกับภาษีและคิด VAT 7% ได้</span></span></label>
        <SubmitButton className="self-end">บันทึก</SubmitButton>
      </form>
      <p className="text-xs text-muted">เลขประจำตัวผู้เสียภาษีของบุคคลธรรมดาคือเลขบัตรประชาชน แสดงบนใบเสร็จที่ลูกค้าเห็น ไม่กรอกก็ได้ถ้าไม่ต้องการ ฟิตเป้าไม่ได้ตรวจสอบสถานะภาษีของคุณ ปรึกษานักบัญชีเรื่องหน้าที่ภาษีของคุณเอง</p>
    </div>
  );
}
