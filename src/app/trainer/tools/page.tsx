import Link from "next/link";
import { ChevronRight, ClipboardList, Inbox, ReceiptText, Contact, Dumbbell, FileHeart, FileSignature, GraduationCap, HeartPulse, IdCard, LineChart, Mail, NotebookPen, Send, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { FORM_GROUPS, FORMS, type ToolIcon } from "@/lib/tool-forms";
import { Badge, PageHeader } from "@/components/ui/misc";

export const metadata = { title: "เครื่องมือเทรนเนอร์" };

const ICON: Record<ToolIcon, LucideIcon> = {
  intake: ClipboardList, health: HeartPulse, workout: Dumbbell, meal: UtensilsCrossed, consent: FileSignature,
  chat: Mail, referral: Send, log: NotebookPen, progress: LineChart, learn: GraduationCap,
};

export default async function TrainerToolsPage() {
  await requireRole("trainer");
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เครื่องมือเทรนเนอร์" description="ทำสื่อแนะนำตัว ส่งแบบฟอร์มให้ลูกค้ากรอกและลงชื่อในแอป (หรือพิมพ์) และออกใบเสร็จให้ลูกค้า" />
      <section className="grid grid-cols-2 gap-3" aria-label="สร้างสื่อแนะนำตัว">
        {([["/trainer/forms", Inbox, "แบบฟอร์มที่ส่ง", "คำตอบและลายเซ็นของลูกค้า"], ["/trainer/receipts", ReceiptText, "ใบเสร็จ/ใบกำกับภาษี", "ออกให้ลูกค้า มีเลขที่เรียงอัตโนมัติ"], ["/trainer/tools/profile", Contact, "โปรไฟล์การ์ด", "รูปแนะนำตัวสำหรับโพสต์ IG, Facebook, LINE"], ["/trainer/tools/card", IdCard, "นามบัตร", "หน้า-หลัง 9×5.5 ซม. พิมพ์ A4 ได้ 10 ใบ"]] as const).map(([href, Icon, t, s]) => (
          <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-[14px] border border-line bg-surface px-3 py-4 text-center transition hover:-translate-y-0.5 md:flex-row md:gap-4 md:p-5 md:text-left">
            <span className="icon-tile grid size-14 shrink-0 place-items-center rounded-2xl text-navy"><Icon size={28} aria-hidden /></span>
            <span className="min-w-0"><span className="block text-[17px] font-semibold">{t}</span><span className="block text-sm text-muted">{s}</span></span>
          </Link>
        ))}
      </section>
      {FORM_GROUPS.map((g) => (
        <section key={g.key} className="flex flex-col gap-2">
          <div><h2 className="text-lg font-semibold">{g.title}</h2><p className="text-sm text-muted">{g.sub}</p></div>
          <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
            {g.key === "start" && (
              <li>
                <Link href="/trainer" className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2 md:px-4">
                  <span className="icon-tile grid size-11 shrink-0 place-items-center rounded-xl text-navy"><FileHeart size={22} aria-hidden /></span>
                  <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-semibold">แบบประเมินในแอป <Badge tone="blue">ในแอป</Badge></span><span className="block text-sm text-muted">ลูกค้ากรอกในแอปตอนเริ่ม ดูผลได้ที่หน้าลูกค้าแต่ละคน</span></span>
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            )}
            {FORMS.filter((f) => f.group === g.key).map((f) => {
              const Icon = ICON[f.icon];
              return (
                <li key={f.key}>
                  <Link href={`/trainer/tools/forms/${f.key}`} className="flex items-center gap-3 px-3 py-3 hover:bg-surface-2 md:px-4">
                    <span className="icon-tile grid size-11 shrink-0 place-items-center rounded-xl text-navy"><Icon size={22} aria-hidden /></span>
                    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-semibold">{f.title}{f.inApp !== false && <Badge tone="blue">ส่งกรอกในแอปได้</Badge>}{f.legal && <Badge tone="yellow">ให้ทนายตรวจ</Badge>}</span><span className="block text-sm text-muted">{f.sub}</span></span>
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="text-xs text-muted">แบบฟอร์มเขียนขึ้นใหม่เป็นภาษาไทยสำหรับฟิตเป้า ใช้คู่กับมาตรฐานที่คุณเรียนมาได้ ข้อมูลสุขภาพที่ลูกค้ากรอกบนกระดาษ ควรเก็บในที่ปลอดภัยและทำลายเมื่อไม่ใช้แล้ว ที่กรอกในแอปเห็นได้เฉพาะคุณกับลูกค้าคนนั้น</p>
    </div>
  );
}
