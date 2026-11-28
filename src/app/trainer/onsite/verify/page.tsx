import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { onsiteProfile } from "@/lib/onsite-data";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { IdUpload } from "@/components/onsite/id-upload";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, PageHeader, Panel } from "@/components/ui/misc";

export const metadata = { title: "ยืนยันตัวตน" };

export default async function OnsiteVerifyPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const sp = await searchParams;
  const p = await onsiteProfile(me.id);
  const st = p?.id_status ?? "none";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ยืนยันตัวตน" description="เทรนที่ยิมคือการพบลูกค้าตัวจริง ฟิตเป้าจึงยืนยันตัวตนเทรนเนอร์ทุกคนก่อนขายแพ็ก" />
      <OnsiteTabs here="/trainer/onsite/verify" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <Panel className="flex flex-col gap-4 p-4">
        <p className="flex flex-wrap items-center gap-2 text-[15px]">
          <ShieldCheck size={20} className={st === "verified" ? "text-green" : "text-muted"} aria-hidden /> สถานะ
          <Badge tone={st === "verified" ? "green" : st === "pending" ? "yellow" : st === "rejected" ? "red" : "neutral"}>{st === "verified" ? "ยืนยันแล้ว" : st === "pending" ? "รอแอดมินตรวจ" : st === "rejected" ? "ต้องส่งใหม่" : "ยังไม่ส่ง"}</Badge>
        </p>
        {st === "rejected" && p?.id_note && <p className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">เหตุผล: {p.id_note}</p>}
        {st === "verified" ? (
          <p className="text-[15px] text-muted">เรียบร้อย ลบรูปบัตรออกจากระบบแล้วหลังตรวจ</p>
        ) : st === "pending" ? (
          <p className="text-[15px] text-muted">ส่งแล้ว ปกติแอดมินตรวจไม่เกิน 1 วันทำการ</p>
        ) : (
          <IdUpload userId={me.id} name={p?.id_legal_name ?? me.full_name ?? ""} />
        )}
        <p className="text-xs text-muted">รูปเก็บในที่เก็บไฟล์ส่วนตัว เห็นได้เฉพาะคุณและผู้ดูแลที่ตรวจ (ทุกครั้งที่เปิดดูถูกบันทึก) และลบทันทีหลังยืนยันผ่าน ข้อมูลส่วนบุคคลจัดการตามประกาศความเป็นส่วนตัว</p>
      </Panel>
    </div>
  );
}
