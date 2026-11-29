import Link from "next/link";
import { getSwitches } from "@/lib/switches";

const TABS = [
  { href: "/trainer/onsite", label: "นัดและลูกค้า" },
  { href: "/trainer/onsite/sell", label: "ขายแพ็ก" },
  { href: "/trainer/onsite/setup", label: "ยิม เวลา ราคา" },
  { href: "/trainer/onsite/verify", label: "ยืนยันตัวตน" },
  { href: "/trainer/onsite/reviews", label: "รีวิว" },
  { href: "/trainer/onsite/promo", label: "โปรโมท" },
];
export async function OnsiteTabs({ here }: { here: string }) {
  const ads = (await getSwitches()).ads;
  return (
    <nav aria-label="เทรนที่ยิม" className="flex gap-1 overflow-x-auto rounded-[14px] bg-surface-2 p-1">
      {TABS.filter((t) => ads || t.href !== "/trainer/onsite/promo").map((t) => (
        <Link key={t.href} href={t.href} aria-current={here === t.href ? "page" : undefined}
          className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${here === t.href ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{t.label}</Link>
      ))}
    </nav>
  );
}
