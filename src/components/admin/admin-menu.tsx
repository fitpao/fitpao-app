import Link from "next/link";
import type { NavItem } from "@/components/shell/nav";

/** every back-office page by group, with what is waiting (phones: the tab bar holds only five) */
export function AdminMenu({ items }: { items: (NavItem & { group: string })[] }) {
  const groups = [...new Set(items.map((i) => i.group))].filter((g) => g !== "ภาพรวม");
  return (
    <details className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] md:hidden">
      <summary className="cursor-pointer px-4 py-3 text-[15px] font-medium">เมนูทั้งหมด{items.some((i) => i.badge) ? ` · มีเรื่องรอ ${items.filter((i) => i.badge).reduce((a, i) => a + (i.badge ?? 0), 0)}` : ""}</summary>
      <div className="flex flex-col gap-3 border-t border-line p-3">
        {groups.map((g) => (
          <div key={g}>
            <p className="px-1 pb-1 text-xs text-muted">{g}</p>
            <ul className="grid grid-cols-2 gap-1.5">
              {items.filter((i) => i.group === g).map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className="flex items-center justify-between gap-2 rounded-[16px] bg-surface-2 px-3 py-2.5 text-sm">
                    <span className="truncate">{i.label}</span>
                    {i.badge ? <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-red px-1 text-[11px] font-semibold text-on-accent">{i.badge}</span> : null}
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
