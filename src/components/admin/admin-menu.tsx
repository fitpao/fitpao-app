import Link from "next/link";
import { NavIcon, type NavItem } from "@/components/shell/nav";

/** every back-office page by group, with what is waiting (phones: the tab bar holds only five) */
export function AdminMenu({ items }: { items: (NavItem & { group: string })[] }) {
  const groups = [...new Set(items.map((i) => i.group))].filter((g) => g !== "ภาพรวม");
  return (
    <details className="group rounded-[18px] border border-line bg-surface md:hidden">
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 py-3 text-[15px] font-semibold">
        <span className="fp-bar">เมนูจัดการระบบ</span>
        {items.some((i) => i.badge) ? <span className="text-sm font-normal text-muted">· มีเรื่องรอ {items.filter((i) => i.badge).reduce((a, i) => a + (i.badge ?? 0), 0)}</span> : null}
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-3">
        {groups.map((g) => (
          <div key={g}>
            <p className="px-1 pb-1.5 text-xs font-semibold text-muted">{g}</p>
            <ul className="grid grid-cols-3 gap-2">
              {items.filter((i) => i.group === g).map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className="relative flex h-full min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-[16px] border border-line bg-[linear-gradient(160deg,#ffffff,#f6f3ff)] px-1.5 py-2.5 text-center text-[13px] leading-tight font-medium">
                    <span className="grid size-9 place-items-center rounded-[12px] bg-brand-soft text-brand-ink"><NavIcon name={i.icon} size={20} /></span>
                    <span className="line-clamp-2">{i.label}</span>
                    {i.badge ? <span className="num absolute top-1.5 right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-red px-1 text-[11px] font-semibold text-on-accent">{i.badge}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
