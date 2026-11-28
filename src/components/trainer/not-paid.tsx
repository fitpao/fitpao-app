import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/**
 * Online coaching starts after the client buys a package (migration 20261130): until then the coach sends no program,
 * meal plan or supplement list. Reading the assessment and chatting stay open.
 */
export function NotPaidYet({ clientId, name, expired, compact = false }: { clientId: string; name: string; expired: boolean; compact?: boolean }) {
  const first = name.split(" ")[0] || "ลูกค้า";
  const title = expired ? `แพ็กเกจของ${first}หมดแล้ว` : `${first}ยังไม่ได้ซื้อแพ็กเกจ`;
  const body = expired
    ? "ส่งโปรแกรม แผนอาหาร และอาหารเสริมใหม่ได้เมื่อลูกค้าต่ออายุ ของที่ส่งไปแล้วลูกค้ายังดูได้"
    : "ส่งโปรแกรม แผนอาหาร และอาหารเสริมได้เมื่อลูกค้าจ่ายแล้ว ระหว่างนี้อ่านแบบประเมินและแชทแนะนำแพ็กเกจได้";
  if (compact) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] bg-yellow-soft px-4 py-3 text-[15px]">
        <span className="min-w-0 flex-1"><span className="font-semibold">{title}</span> · <span className="text-ink/80">{body}</span></span>
        <Link href={`/trainer/chat/${clientId}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink"><MessageCircle size={16} aria-hidden /> แชท</Link>
      </div>
    );
  }
  return (
    <section aria-label={title} className="flex flex-col items-center gap-3 rounded-[20px] border border-line bg-surface px-5 py-8 text-center">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="max-w-md text-[15px] text-muted">{body}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={`/trainer/chat/${clientId}`} className={buttonClass("primary", "md")}><MessageCircle size={16} aria-hidden /> แชทกับ{first}</Link>
        <Link href={`/trainer/clients/${clientId}`} className={buttonClass("secondary", "md")}>กลับไปหน้าลูกค้า</Link>
      </div>
    </section>
  );
}
