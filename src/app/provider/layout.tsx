import { redirect } from "next/navigation";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { ownedProviders } from "@/lib/wellness-data";
import { AppShell } from "@/components/shell/app-shell";
import type { NavItem } from "@/components/shell/nav";
import type { UserRole } from "@/types/db";

/** หน้าร้าน Wellness (README 6.46): for the account the team linked to a provider at หลังบ้าน → Wellness */
export default async function ProviderLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentProfile();
  if (!me) redirect("/login?next=/provider");
  if (me.suspended_at) redirect("/suspended");
  if (needsLegal(me)) redirect("/legal/accept");
  const ps = await ownedProviders(me.id);
  if (!ps.length) redirect(homePathFor(me.role as UserRole));
  const items: NavItem[] = [
    { href: "/provider", label: "นัดวันนี้", icon: "calendar" },
    { href: "/provider/history", label: "ประวัติและค่าธรรมเนียม", short: "ประวัติ", icon: "reports" },
    { href: homePathFor(me.role as UserRole), label: "กลับหน้าหลัก", short: "หน้าหลัก", icon: "home" },
  ];
  return (
    <AppShell items={items} name={ps.length === 1 ? ps[0].name : `${ps.length} ร้าน`} roleLabel="ผู้ให้บริการ Wellness" homeHref="/provider" accountHref={homePathFor(me.role as UserRole)}>
      {children}
    </AppShell>
  );
}
