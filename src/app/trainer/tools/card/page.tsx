import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { loadCardInfo } from "@/lib/trainer-tools-data";
import { BusinessCardMaker } from "@/components/tools/cards";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "นามบัตร" };

export default async function BusinessCardPage() {
  const me = await requireRole("trainer");
  const info = await loadCardInfo(me);
  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-4">
        <Link href="/trainer/tools" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> เครื่องมือ</Link>
        <PageHeader title="นามบัตร" description="ขนาดมาตรฐาน 9 × 5.5 ซม. หน้า-หลัง ความละเอียด 300 dpi พร้อมส่งร้านพิมพ์" />
      </div>
      <BusinessCardMaker info={info} />
    </div>
  );
}
