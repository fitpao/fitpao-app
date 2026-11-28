"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sub-pages about one client; scrolls sideways on phones */
export function ClientTabs({ clientId, athlete }: { clientId: string; athlete: boolean }) {
  const pathname = usePathname();
  const base = `/trainer/clients/${clientId}`;
  const tabs = [
    { href: base, label: "ภาพรวม" },
    { href: `${base}/supplements`, label: "อาหารเสริม" },
    ...(athlete ? [{ href: `${base}/athlete`, label: "สุขภาพนักกีฬา" }] : []),
    { href: `${base}/intake`, label: "แบบประเมิน" },
    { href: `${base}/report`, label: "สรุปรายเดือน" },
  ];
  return (
    <nav aria-label="ข้อมูลลูกค้า" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ul className="flex min-w-max gap-1 border-b border-line">
        {tabs.map((t) => {
          const active = t.href === base ? pathname === base || pathname.startsWith(`${base}/workouts`) : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px inline-flex h-11 items-center border-b-2 px-3 text-[15px] ${active ? "border-brand font-semibold text-brand-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
