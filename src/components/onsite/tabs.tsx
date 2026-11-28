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
    <nav aria-label="เทรนที่ยิม" className="flex gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1 shadow-[var(--shadow-card)]">
      {TABS.filter((t) => ads || t.href !== "/trainer/onsite/promo").map((t) => (
        <Link key={t.href} href={t.href} aria-current={here === t.href ? "page" : undefined}
          className={`flex-1 rounded-full px-3.5 py-2 text-center text-sm whitespace-nowrap transition-colors ${here === t.href ? "bg-brand font-semibold text-on-brand shadow-[0_6px_14px_-8px_rgba(80,48,181,0.8)]" : "text-muted hover:text-ink"}`}>{t.label}</Link>
      ))}
    </nav>
  );
}
