import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";
import type { NavItem } from "@/components/shell/nav";
import { NAV_ICONS } from "@/components/shell/nav-icons";

/** a short line under each group's name so it is clear what is inside */
const GROUP_HINT: Record<string, string> = {
  "เงินเข้า-ออก": "สลิปโอน ถอนเงิน รายได้ ราคา",
  "ผู้ใช้และเทรนเนอร์": "บัญชี อนุมัติเทรนเนอร์ คำขอ แฟ้มคดี",
  "ยิมและเทรนที่ยิม": "ยิมพาร์ทเนอร์ เทรนที่ยิม รีวิว Wellness",
  "การตลาด": "ดีล โฆษณา ภารกิจ ภาพ AI",
  "ตั้งค่าและระบบ": "สวิตช์ ท่าฝึก แก้ข้อมูล PDPA บันทึก",
};

const Badge = ({ n }: { n: number }) => (
  <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-red px-1.5 text-[11px] font-semibold text-on-accent">{n > 99 ? "99+" : n}</span>
);

/**
 * The overview's menu (6.64). First what is waiting on an admin, most first; then every page in its group, as icons —
 * always open on a phone (the tab bar holds only five). On a computer the side menu has the same groups.
 */
export function AdminMenu({ items }: { items: (NavItem & { group: string })[] }) {
  const waiting = items.filter((i) => (i.badge ?? 0) > 0).sort((a, b) => (b.badge ?? 0) - (a.badge ?? 0));
  const groups = [...new Set(items.map((i) => i.group))].filter((g) => g !== "ภาพรวม");
  return (
    <>
      <section aria-labelledby="admin-waiting" className="rounded-[16px] border border-line bg-surface p-4">
        <h2 id="admin-waiting" className="flex items-center gap-2 text-[17px] font-semibold">
          เรื่องที่รอคุณ {waiting.length > 0 && <Badge n={waiting.reduce((a, i) => a + (i.badge ?? 0), 0)} />}
        </h2>
        {waiting.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-[15px] text-muted"><CheckCircle2 size={18} className="text-green" aria-hidden /> ไม่มีเรื่องค้าง</p>
        ) : (
          <ul className="mt-2 grid gap-x-4 md:grid-cols-2 lg:grid-cols-3">
            {waiting.map((i) => {
              const Icon = NAV_ICONS[i.icon];
              return (
                <li key={i.href} className="border-b border-line last:border-0 md:[&:nth-last-child(-n+2)]:border-0 lg:[&:nth-last-child(-n+3)]:border-0">
                  <Link href={i.href} className="flex min-h-12 items-center gap-3 py-2 text-[15px] hover:text-brand-ink">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-red-soft text-red"><Icon size={18} aria-hidden /></span>
                    <span className="min-w-0 flex-1 truncate font-medium">{i.label}</span>
                    <Badge n={i.badge ?? 0} />
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <nav aria-label="เมนูหลังบ้านตามหมวด" className="flex flex-col gap-3 md:hidden">
        {groups.map((g) => (
          <section key={g} className="rounded-[16px] border border-line bg-surface p-4">
            <h2 className="text-[16px] font-semibold">{g}</h2>
            {GROUP_HINT[g] && <p className="text-[13px] text-muted">{GROUP_HINT[g]}</p>}
            <ul className="mt-3 grid grid-cols-3 gap-x-2 gap-y-3">
              {items.filter((i) => i.group === g).map((i) => {
                const Icon = NAV_ICONS[i.icon];
                return (
                  <li key={i.href}>
                    <Link href={i.href} className="flex flex-col items-center gap-1.5 text-center">
                      <span className="relative grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink">
                        <Icon size={22} aria-hidden />
                        {i.badge ? <span className="absolute -top-1.5 -right-1.5"><Badge n={i.badge} /></span> : null}
                      </span>
                      <span className="text-[13px] leading-tight">{i.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
    </>
  );
}
