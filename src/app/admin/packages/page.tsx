import { requireAdmin } from "@/lib/admin";
import { athleteEnabled } from "@/lib/switches";
import { formatTHB } from "@/lib/format";
import { adminSavePackage } from "@/actions/admin";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { Package } from "@/types/db";

export const metadata = { title: "แพ็กเกจ" };

function PackageForm({ p, athleteOn }: { p?: Package; athleteOn: boolean }) {
  return (
    <form action={adminSavePackage} className="flex flex-col gap-3 p-4">
      <input type="hidden" name="back" value="/admin/packages" />
      {p && <input type="hidden" name="package_id" value={p.id} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Label>ชื่อ<Input name="name" defaultValue={p?.name} maxLength={60} required /></Label>
        <Label>ระยะเวลา (เดือน)<Input name="duration_months" type="number" min={1} max={24} defaultValue={p?.duration_months ?? 1} required /></Label>
        <Label>ราคา (บาท)<Input name="price_baht" type="number" min={20} step="1" defaultValue={p ? p.price_satang / 100 : ""} required /></Label>
        <Label>
          ประเภท
          <Select name="tier" defaultValue={p?.tier ?? "standard"}>
            <option value="standard">ทั่วไป</option>
            <option value="athlete">{athleteOn ? "นักกีฬา" : "นักกีฬา (ปิดอยู่ ยังไม่เปิดขาย)"}</option>
          </Select>
        </Label>
      </div>
      <Label>คำอธิบายสั้น<Input name="description" defaultValue={p?.description ?? ""} maxLength={300} /></Label>
      <Label hint="บรรทัดละ 1 ข้อ สูงสุด 12 ข้อ">สิ่งที่ได้<Textarea name="features" defaultValue={p?.features.join("\n") ?? ""} rows={4} /></Label>
      <div className="flex flex-wrap items-end gap-4">
        <Label>ลำดับแสดง<Input name="sort_order" type="number" min={0} max={999} defaultValue={p?.sort_order ?? 0} className="w-24" /></Label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" name="is_active" defaultChecked={p?.is_active ?? true} className="size-4" /> เปิดขาย</label>
        <SubmitButton size="sm">{p ? "บันทึก" : "เพิ่มแพ็กเกจ"}</SubmitButton>
      </div>
    </form>
  );
}

export default async function AdminPackages({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db } = await requireAdmin();
  const { data } = await db.from("packages").select("*").order("tier").order("sort_order");
  const pkgs = (data ?? []) as Package[];
  const athleteOn = await athleteEnabled();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แพ็กเกจ" description="ราคาใหม่ใช้กับการซื้อครั้งถัดไป ลูกค้าที่จ่ายแล้วไม่กระทบ ปิดขายแทนการลบเพื่อเก็บประวัติ" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {pkgs.map((p) => (
        <Panel key={p.id}>
          <details>
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3">
              <span className="font-semibold">{p.name}</span>
              <span className="num text-muted">{formatTHB(p.price_satang)} · {p.duration_months} เดือน</span>
              <Badge tone={p.tier === "athlete" ? "blue" : "neutral"}>{p.tier === "athlete" ? (athleteOn ? "นักกีฬา" : "นักกีฬา · ปิดอยู่") : "ทั่วไป"}</Badge>
              {!p.is_active && <Badge tone="red">ปิดขาย</Badge>}
              <span className="ml-auto text-sm font-medium text-brand-ink">แก้ไข</span>
            </summary>
            <div className="border-t border-line"><PackageForm p={p} athleteOn={athleteOn} /></div>
          </details>
        </Panel>
      ))}
      <Panel>
        <PanelHeader title="เพิ่มแพ็กเกจใหม่" />
        <PackageForm athleteOn={athleteOn} />
      </Panel>
    </div>
  );
}
