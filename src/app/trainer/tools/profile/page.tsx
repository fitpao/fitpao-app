import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { loadCardInfo } from "@/lib/trainer-tools-data";
import { ProfileCardMaker } from "@/components/tools/cards";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "โปรไฟล์การ์ด" };

export default async function ProfileCardPage() {
  const me = await requireRole("trainer");
  const info = await loadCardInfo(me);
  return (
    <div className="flex flex-col gap-4">
      <Link href="/trainer/tools" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> เครื่องมือ</Link>
      <PageHeader title="โปรไฟล์การ์ด" description="รูปแนะนำตัวพร้อม QR ลิงก์เชิญ ใช้โพสต์ IG, Facebook หรือส่งใน LINE" />
      <ProfileCardMaker info={info} />
    </div>
  );
}
