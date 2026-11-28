"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ONLINE_PAGES = ["/client/online", "/client/workouts", "/client/form-check", "/client/supplements", "/client/reports"];

/** no online package: said on the online coaching pages only (not on home, the shared pages or the gym side) */
export function OnlineBanner({ expired }: { expired: boolean }) {
  const path = usePathname();
  if (!ONLINE_PAGES.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  return (
    <div className="border-b border-line bg-yellow-soft px-4 py-2.5 text-sm md:px-8">
      {expired ? "แพ็กเกจออนไลน์หมดแล้ว" : "ยังไม่มีแพ็กเกจเทรนออนไลน์"}{" "}
      <Link href="/client/billing" className="font-medium text-brand-ink underline underline-offset-4">
        {expired ? "ต่ออายุ" : "เลือกแพ็กเกจ"}
      </Link>
    </div>
  );
}
