import Link from "next/link";
import { ArrowRightLeft, MapPin } from "lucide-react";
import { gymPic, requireGymStaff } from "@/lib/gym-data";
import { ImageField } from "@/components/coach/image-field";
import { createAdminClient } from "@/lib/supabase/admin";
import { homePathFor } from "@/lib/auth";
import { mapsLink } from "@/lib/geo";
import { POLICY } from "@/lib/gym";
import { gymSaveInfo, gymSwitch } from "@/actions/gym";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { UserRole } from "@/types/db";

export const metadata = { title: "ข้อมูลยิม" };

export default async function GymInfoPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { me, gym, gyms } = await requireGymStaff();
  const sp = await searchParams;
  const owner = gym.role === "owner";
  const { data: staff } = await createAdminClient().from("gym_staff").select("role, person:profiles!gym_staff_profile_id_fkey(full_name)").eq("gym_id", gym.id);
  const at = gym.lat != null && gym.lng != null ? { lat: gym.lat, lng: gym.lng } : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={gym.name} description={[gym.area, gym.address].filter(Boolean).join(" · ") || undefined} />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {gyms.length > 1 && (
        <Panel className="flex flex-wrap items-center gap-2 p-4">
          <ArrowRightLeft size={18} className="text-muted" aria-hidden />
          <span className="text-sm text-muted">สลับยิม</span>
          {gyms.map((g) => (
            <form key={g.id} action={gymSwitch}>
              <input type="hidden" name="gym_id" value={g.id} />
              <button type="submit" className={buttonClass(g.id === gym.id ? "primary" : "secondary", "sm")} aria-pressed={g.id === gym.id}>{g.name}</button>
            </form>
          ))}
        </Panel>
      )}

      <Panel className="flex flex-col gap-2 p-4 text-[15px]">
        <p className="flex flex-wrap items-center gap-2"><MapPin size={18} className={at ? "text-green" : "text-muted"} aria-hidden />{at ? <a href={mapsLink(at)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-ink underline-offset-4 hover:underline">เปิดตำแหน่งใน Google Maps</a> : "ยังไม่มีพิกัด"}</p>
        <p className="text-sm text-muted">ชื่อ ที่อยู่ และพิกัดยิม ติดต่อผู้ดูแลฟิตเป้าให้แก้</p>
        <p className="text-sm">เทรนเนอร์ข้างนอก: <span className="font-medium">{POLICY[gym.trainer_policy].short} {POLICY[gym.trainer_policy].label}</span></p>
        <p className="text-sm">{gym.partner ? <Badge tone="green">เปิดขายในแอปแล้ว</Badge> : <Badge tone="neutral">ยังไม่เปิดขายในแอป</Badge>}</p>
      </Panel>

      <Panel>
        <PanelHeader title="รูปและข้อมูลยิม" action={<Badge tone="green">มีผลทันที</Badge>} />
        <form action={gymSaveInfo} className="flex flex-col gap-3 p-4">
          <fieldset disabled={!owner} className="flex flex-col gap-3">
            {/* the owner's own pictures and words (README 6.43): live at once, the team sees each change */}
            {owner && (
              <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
                <ImageField userId={me.id} name="logo" label="โลโก้" hint="รูปสี่เหลี่ยมจัตุรัส" current={gymPic(gym.logo_path)} wide={false} maxSide={600} />
                <ImageField userId={me.id} name="cover" label="รูป cover" hint="รูปแนวนอน บรรยากาศในยิม" current={gymPic(gym.cover_path)} />
              </div>
            )}
            <Label hint="เช่น ทุกวัน 06:00–22:00">เวลาเปิด<Input name="open_hours" defaultValue={gym.open_hours ?? ""} maxLength={60} /></Label>
            <Label hint="คั่นด้วยจุลภาค สูงสุด 15">สิ่งอำนวยความสะดวก<Textarea name="amenities" defaultValue={gym.amenities.join(", ")} rows={2} /></Label>
            <Label hint="ไม่เกิน 600 ตัวอักษร ใส่เบอร์โทร ไลน์ หรือลิงก์ไม่ได้">แนะนำยิม<Textarea name="about" defaultValue={gym.about ?? ""} rows={3} maxLength={600} /></Label>
          </fieldset>
          {owner ? <div><SubmitButton size="sm">บันทึก</SubmitButton></div> : <p className="text-xs text-muted">เจ้าของยิมเป็นคนแก้</p>}
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="ทีมงานที่เข้าหน้ายิมได้" action={<span className="text-xs text-muted">เพิ่ม/ลบ ติดต่อผู้ดูแลฟิตเป้า</span>} />
        <ul className="divide-y divide-line">
          {(staff ?? []).map((s, i) => {
            const p = (Array.isArray(s.person) ? s.person[0] : s.person) as { full_name: string } | null;
            return <li key={i} className="flex items-center gap-2 px-4 py-2.5 text-[15px]"><span className="flex-1">{p?.full_name || "ผู้ใช้"}</span><Badge tone={s.role === "owner" ? "blue" : "neutral"}>{s.role === "owner" ? "เจ้าของ" : "พนักงาน"}</Badge></li>;
          })}
        </ul>
      </Panel>

      <Link href={homePathFor(me.role as UserRole)} className="text-sm font-medium text-brand-ink">← กลับไปหน้าบัญชีของฉัน ({me.full_name || "ฉัน"})</Link>
    </div>
  );
}
