import Link from "next/link";
import { LogOut } from "lucide-react";
import { signOut } from "@/actions/auth";
import { AccountLink } from "./account-link";
import { Logo } from "@/components/brand";
import { Avatar } from "@/components/ui/misc";
import { BottomNav, SideNav, type NavItem } from "./nav";
import { NavMark } from "@/components/ui/back-arrow";
import { PhoneTopBar } from "./phone-top-bar";

export function AppShell({
  items,
  name,
  avatar = null,
  roleLabel,
  homeHref,
  accountHref,
  banner,
  skin = "",
  bareHome = false,
  children,
}: {
  accountHref: string;
  items: NavItem[];
  name: string;
  /** the account's own picture (avatarSrc), shown instead of the initials (README 6.54) */
  avatar?: string | null;
  roleLabel: string;
  homeHref: string;
  banner?: React.ReactNode;
  /** an extra class for one role's shell, e.g. "client-v5" (README 6.49); the V7 look itself is global (6.51) */
  skin?: string;
  /** the home page draws its own header (logo, bell, account), so the phone's top bar hides there */
  bareHome?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`min-h-dvh md:grid md:grid-cols-[236px_minmax(0,1fr)] print:block ${skin}`}>
      <aside className="sticky top-0 hidden h-dvh flex-col bg-nav bg-[radial-gradient(120%_40%_at_0%_100%,rgba(112,71,235,0.45)_0%,rgba(112,71,235,0)_70%)] px-3 py-5 text-nav-fg md:flex">
        <div className="px-3">
          <Logo href={homeHref} white height={34} />
        </div>
        <SideNav items={items} />
        <div className="mt-auto flex items-center gap-3 border-t border-white/10 px-3 pt-4">
          <Link href={accountHref} className="flex min-w-0 flex-1 items-center gap-3 rounded-md hover:opacity-90">
            <Avatar name={name} src={avatar} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-white">{name || "ผู้ใช้"}</span>
              <span className="block text-xs text-nav-muted">{roleLabel}</span>
            </span>
          </Link>
          <form action={signOut}>
            <button type="submit" className="grid size-10 place-items-center rounded-full text-nav-muted hover:bg-white/10 hover:text-white" aria-label="ออกจากระบบ">
              <LogOut size={18} />
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <PhoneTopBar hideAt={bareHome ? homeHref : undefined} homeHref={homeHref} items={items}
          logo={<Logo href={homeHref} height={26} />}
          account={
            <div className="flex items-center gap-1">
              {/* admin, gym and provider have no account page with a sign-out button, so the phone bar carries it (6.62) */}
              {!accountHref.endsWith("/account") && (
                <form action={signOut}>
                  <button type="submit" className="grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink" aria-label="ออกจากระบบ">
                    <LogOut size={20} aria-hidden />
                  </button>
                </form>
              )}
              <AccountLink href={accountHref}><Avatar name={name} size={32} src={avatar} /></AccountLink>
            </div>
          } />
        {banner}
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-10">{children}</main>
        <BottomNav items={items} name={name} />
        <NavMark />
      </div>
    </div>
  );
}
