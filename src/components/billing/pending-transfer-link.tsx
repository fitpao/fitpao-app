"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** the "รอโอนเงิน" strip, hidden on the pay pages themselves (they already show the account and QR) */
export function PendingTransferLink({ href, children }: { href: string; children: ReactNode }) {
  const path = usePathname();
  if (path.startsWith("/pay/") || path.startsWith("/client/billing/pay/")) return null;
  return (
    <Link href={href} className="flex items-center gap-3 border-b border-line bg-brand-soft px-4 py-2.5 text-brand-ink hover:brightness-[0.98] md:px-8">
      {children}
    </Link>
  );
}
