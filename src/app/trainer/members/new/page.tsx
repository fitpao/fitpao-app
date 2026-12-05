import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { expiryAfterMonths, renewalStart } from "@/lib/own-packs";
import { loadFormContext } from "@/lib/trainer-tools-data";
import { addOwnPack } from "@/actions/own-packs";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เพิ่มสมาชิก" };
const sel = "h-10 w-full rounded-md border border-line bg-surface px-3 text-[15px]";

/** a package sold outside the app (or its renewal, prefilled from the old one) */
export default async function NewMemberPage({ searchParams }: { searchParams: Promise<{ error?: string; renew?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const today = todayISO();
  const { clients } = await loadFormContext(me);
  const old = /^[0-9a-f-]{36}$/i.test(sp.renew ?? "")
    ? ((await (await createClient()).from("own_packs").select("id, client_id, member_name, member_phone, title, sessions, price_satang, starts_on, expires_on").eq("id", sp.renew!).eq("trainer_id", me.id).maybeSingle()).data as { id: string; client_id: string | null; member_name: string; member_phone: string | null; title: string; sessions: number | null; price_satang: number; starts_on: string; expires_on: string | null } | null)
    : null;
  const start = old ? renewalStart(old, today) : today;
  const months = old?.expires_on ? Math.max(1, Math.round((Date.parse(old.expires_on) - Date.parse(old.starts_on)) / (30.4 * 86_400_000))) : 3;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Link href="/trainer/members" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> สมาชิกของฉัน</Link>
      <PageHeader title={old ? `ต่ออายุ ${old.member_name}` : "เพิ่มสมาชิก"} description="บันทึกแพ็กที่ลูกค้าซื้อกับคุณโดยตรง (ไม่ผ่านแอป) เพื่อตัดครั้ง เตือนต่ออายุ และออกใบเสร็จ" />
      <AdminNotice error={sp.error} />
      <form action={addOwnPack} className="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
        {old && <input type="hidden" name="renewed_from" value={old.id} />}
        <label className="flex flex-col gap-1.5 text-sm font-medium">ลูกค้าในแอป (ถ้ามี ลูกค้าจะเห็นแพ็กในแอปด้วย)
          <select name="client_id" defaultValue={old?.client_id ?? ""} className={sel}>
            <option value="">ไม่อยู่ในแอป / พิมพ์ชื่อเอง</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อสมาชิก<Input name="member_name" defaultValue={old?.member_name ?? ""} maxLength={120} placeholder="เว้นว่างถ้าเลือกลูกค้าในแอป" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">เบอร์โทร (ถ้ามี)<Input name="member_phone" defaultValue={old?.member_phone ?? ""} inputMode="tel" maxLength={20} /></label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อแพ็ก<Input name="title" defaultValue={old?.title ?? "แพ็กเทรนส่วนตัว"} maxLength={120} required /></label>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">แบบแพ็ก
            <select name="kind" defaultValue={old && old.sessions == null ? "time" : "sessions"} className={sel}><option value="sessions">นับครั้ง</option><option value="time">เหมาช่วงเวลา (ไม่จำกัดครั้ง)</option></select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">จำนวนครั้ง<Input name="sessions" type="number" min={1} max={500} defaultValue={old?.sessions ?? 10} className="num" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">ราคา (บาท)<Input name="price" inputMode="decimal" defaultValue={old ? String(Number(old.price_satang) / 100) : ""} className="num" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">วันเริ่ม<Input name="starts_on" type="date" defaultValue={start} required /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">วันหมดอายุ (ว่างได้ถ้านับครั้งไม่มีวันหมด)<Input name="expires_on" type="date" defaultValue={expiryAfterMonths(start, months)} min={start} /></label>
        </fieldset>
        <label className="flex flex-col gap-1.5 text-sm font-medium">หมายเหตุ<Textarea name="note" rows={2} maxLength={300} /></label>
        <label className="inline-flex items-center gap-2 text-[15px]"><input type="checkbox" name="with_receipt" defaultChecked className="size-4 accent-[var(--brand)]" /> ออกใบเสร็จต่อเลย (ถ้าใส่ราคา)</label>
        <SubmitButton size="lg" className="w-full">{old ? "ต่ออายุ" : "บันทึกสมาชิก"}</SubmitButton>
      </form>
      <p className="text-xs text-muted">เงินค่าแพ็กนี้ลูกค้าจ่ายคุณโดยตรง ฟิตเป้าไม่ได้รับหรือหักค่าธรรมเนียม ข้อมูลเห็นเฉพาะคุณ (และลูกค้าคนนั้น ถ้าเลือกจากแอป)</p>
    </div>
  );
}
