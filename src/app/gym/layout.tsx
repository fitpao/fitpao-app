import { requireGymStaff } from "@/lib/gym-data";
import { getSwitches } from "@/lib/switches";
import { AppShell } from "@/components/shell/app-shell";
import type { NavItem } from "@/components/shell/nav";

/** หน้ายิม: for accounts the admin added as gym staff (owner or front desk) */
export default async function GymLayout({ children }: { children: React.ReactNode }) {
  const { gym } = await requireGymStaff();
  const owner = gym.role === "owner";
  const items: NavItem[] = [
    { href: "/gym", label: "เคาน์เตอร์", icon: "scan" },
    { href: "/gym/sales", label: "ยอดขาย", icon: "reports" },
    { href: "/gym/sell", label: "ขายในแอป", icon: "store" },
    { href: "/gym/quests", label: "ภารกิจ", icon: "quests", mobile: (await getSwitches()).quests },
    ...(owner ? [{ href: "/gym/money", label: "เงิน", icon: "earnings" } as NavItem] : []),
    ...(owner && (await getSwitches()).ads ? [{ href: "/gym/promo", label: "โปรโมท", icon: "promo", mobile: false } as NavItem] : []),
    { href: "/gym/info", label: "ยิม", icon: "gyms" },
  ];
  return (
    <AppShell items={items} name={gym.name} roleLabel={owner ? "เจ้าของยิม" : "พนักงานยิม"} homeHref="/gym" accountHref="/gym/info">
      {children}
    </AppShell>
  );
}
