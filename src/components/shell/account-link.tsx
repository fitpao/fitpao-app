"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** The phone bar's account picture. On the account page itself it would link to the same page and do nothing, so it hides there (6.62). */
export function AccountLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  if (path === href) return null;
  return (
    <Link href={href} className="block rounded-full" aria-label="บัญชีของฉัน">
      {children}
    </Link>
  );
}
