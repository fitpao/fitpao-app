import { Check } from "lucide-react";
import { saveCoachBasics } from "@/actions/self-edit";
import { ImageField } from "@/components/coach/image-field";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

/**
 * What a trainer changes on their page themselves, live at once (README 6.43): cover, headline, about, years,
 * specialties. No phone, LINE, e-mail or links. The name, face photo, certificates and link wait for the admin.
 */
export function CoachBasicsForm({ userId, back, v }: {
  userId: string; back: "/trainer/profile" | "/trainer/onsite/setup";
  v: { coverUrl: string | null; headline: string; about: string; years: number | null; specialties: string[] };
}) {
  return (
    <Panel>
      <PanelHeader title="หน้าโปรไฟล์" action={<Badge tone="green">มีผลทันที</Badge>} />
      <form action={saveCoachBasics} className="flex flex-col gap-4 p-4">
        <input type="hidden" name="back" value={back} />
        <ImageField userId={userId} name="cover" label="รูป cover" hint="รูปแนวนอน เช่น บรรยากาศตอนเทรน" current={v.coverUrl} />
        <Label hint="1 ประโยค เช่น เทรนให้ถูกฟอร์ม ลดไขมันแบบยั่งยืน">คำโปรย<Input name="headline" defaultValue={v.headline} maxLength={120} /></Label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Label>ประสบการณ์ (ปี)<Input name="years" type="number" inputMode="numeric" min={0} max={60} defaultValue={v.years ?? 0} className="num" /></Label>
          <Label hint="คั่นด้วยจุลภาค ไม่เกิน 8 อย่าง">ความเชี่ยวชาญ<Input name="specialties" defaultValue={v.specialties.join(", ")} maxLength={300} /></Label>
        </div>
        <Label>เกี่ยวกับฉัน<Textarea name="about" defaultValue={v.about} maxLength={1000} rows={4} /></Label>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton size="sm"><Check size={16} aria-hidden /> บันทึก</SubmitButton>
          <span className="text-xs text-muted">ใส่เบอร์โทร ไลน์ อีเมล หรือลิงก์ไม่ได้ · ทีมงานเห็นทุกการแก้และย้อนคืนได้</span>
        </div>
      </form>
    </Panel>
  );
}
