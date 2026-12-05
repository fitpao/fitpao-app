import { requireAdmin } from "@/lib/admin";
import { adminNav } from "@/lib/admin-nav";
import { AppShell } from "@/components/shell/app-shell";
import { avatarSrc } from "@/lib/avatar";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { admin, db } = await requireAdmin();
  // badge = something waiting for an admin · group = the side menu's heading (6.64: one block per group)
  const items = (await adminNav(db)).map((i) => (i.group === "ภาพรวม" ? { ...i, group: undefined } : i));
  return (
    <AppShell items={items} name={admin.full_name} avatar={avatarSrc(admin.avatar_url)} roleLabel="ผู้ดูแลระบบ" homeHref="/admin" accountHref="/admin">
      {children}
    </AppShell>
  );
}
