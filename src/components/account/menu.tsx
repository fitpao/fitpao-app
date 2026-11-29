import Link from "next/link";
import { ChevronRight, LogOut, type LucideIcon } from "lucide-react";
import { signOut } from "@/actions/auth";

export interface MenuItem { href: string; label: string; icon?: LucideIcon; badge?: { text: string; tone: "red" | "yellow" | "blue" } | null; hint?: string }
const BADGE = { red: "bg-red-soft text-red", yellow: "bg-yellow-soft text-ink", blue: "bg-brand-soft text-brand-ink" } as const;

/** Grab-style settings list: icon, label, optional badge, chevron */
export function MenuSection({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <section className="flex flex-col">
      <h2 className="mb-1 px-1 text-lg font-semibold">{title}</h2>
      <ul className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
        {items.map((m) => (
          <li key={m.href} className="border-b border-line last:border-0">
            <Link href={m.href} className="flex min-h-13 items-center gap-3 px-4 py-3 hover:bg-surface-2">
              {m.icon && <m.icon size={20} className="shrink-0 text-muted" aria-hidden />}
              <span className="min-w-0 flex-1 text-[15px]">{m.label}</span>
              {m.hint && <span className="shrink-0 text-sm text-muted">{m.hint}</span>}
              {m.badge && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[m.badge.tone]}`}>{m.badge.text}</span>}
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SignOutRow() {
  return (
    <form action={signOut}>
      <button type="submit" className="flex w-full items-center gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3 text-[15px] font-medium text-red hover:bg-red-soft">
        <LogOut size={20} aria-hidden /> ออกจากระบบ
      </button>
    </form>
  );
}
