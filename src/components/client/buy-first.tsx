import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Icon3D } from "@/components/brand";
import { buttonClass } from "@/components/ui/button";

/**
 * Online coaching starts after buying a package: shown where the coach's work would be (program, form checks)
 * to a client who joined a coach but hasn't bought one yet, or whose package ran out (renew).
 */
export function BuyFirst({ coach, what, expired = false }: { coach: string | null; what: string; expired?: boolean }) {
  const name = coach?.split(" ")[0] || "โค้ช";
  return (
    <section aria-label={expired ? "ต่ออายุแพ็กเกจ" : "เลือกแพ็กเกจก่อนเริ่ม"} className="flex flex-col items-center gap-3 rounded-[20px] border border-line bg-surface px-5 py-7 text-center shadow-[var(--shadow-card)]">
      <span className="grid size-20 place-items-center rounded-full bg-[linear-gradient(150deg,#f3efff,#e4dbff)]"><Icon3D name="package" size={58} /></span>
      <h2 className="text-xl font-bold">{expired ? "แพ็กเกจหมดแล้ว ต่ออายุเพื่อเทรนต่อ" : "เลือกแพ็กเกจก่อนเริ่มเทรนกับโค้ช"}</h2>
      <p className="max-w-md text-[15px] text-muted">
        {expired
          ? `ต่ออายุแล้ว${name}ส่ง${what}ใหม่ได้ทันที ของเดิมยังดูได้ครบ`
          : `${name}จะส่ง${what}ให้หลังซื้อแพ็กเกจ ระหว่างนี้ทำแบบประเมินให้เสร็จ และทักแชทถาม${name}ได้เลย`}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/client/billing" className={buttonClass("primary", "md")}>{expired ? "ต่ออายุแพ็กเกจ" : "เลือกแพ็กเกจ"}</Link>
        {!expired && <Link href="/client/chat" className={buttonClass("secondary", "md")}><MessageCircle size={16} aria-hidden /> ทักแชท{name}</Link>}
      </div>
    </section>
  );
}
