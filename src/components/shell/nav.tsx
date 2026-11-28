"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon3D, type BrandIcon } from "@/components/brand";
import { Activity, Banknote, CalendarCheck, CircleUser, ClipboardCheck, ClipboardList, CreditCard, Dumbbell, FileText, FolderOpen, Goal, HeartPulse, House, ImagePlus, IdCard, LayoutDashboard, ListChecks, MapPinned, Medal, Megaphone, MessageCircle, Package, Percent, Pill, Scale, ScanLine, ScrollText, Search, ShieldCheck, Star, Store, Tags, TicketPercent, ToggleRight, Trophy, Users, UtensilsCrossed, Video, Wallet, Wrench, type LucideIcon } from "lucide-react";

// ไอคอนส่งข้าม server → client เป็น function ไม่ได้ จึงส่งเป็นชื่อแล้วแปลงที่นี่
const ICONS = {
  home: House,
  workouts: Dumbbell,
  meals: UtensilsCrossed,
  video: Video,
  chat: MessageCircle,
  billing: CreditCard,
  clients: Users,
  review: ClipboardCheck,
  body: Scale,
  intake: ClipboardList,
  reports: FileText,
  earnings: Wallet,
  wallet: Wallet,
  rank: Medal,
  account: CircleUser,
  supps: Pill,
  athlete: Activity,
  dashboard: LayoutDashboard,
  payouts: Banknote,
  packages: Package,
  audit: ScrollText,
  pdpa: ShieldCheck,
  switches: ToggleRight,
  pricing: Percent,
  price: Tags,
  gyms: MapPinned,
  tools: Wrench,
  scan: ScanLine,
  store: Store,
  star: Star,
  quests: Trophy,
  promo: Megaphone,
  deals: TicketPercent,
  cases: FolderOpen,
  goal: Goal,
  health: HeartPulse,
  calendar: CalendarCheck,
  search: Search,
  profile: IdCard,
  today: ListChecks,
  image: ImagePlus,
} satisfies Record<string, LucideIcon>;

export interface NavItem {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  badge?: number;
  /** false = ซ่อนจากแถบล่างบนมือถือ (แถบล่างรับได้ 5 ช่อง) */
  mobile?: boolean;
  /** false = แถบล่างบนมือถือเท่านั้น (เมนูด้านข้างมีที่อื่นแล้ว เช่น ชื่อด้านล่างเปิดหน้าบัญชี) */
  desktop?: boolean;
  /** หัวข้อเหนือรายการในเมนูด้านข้าง (เช่น ของฉัน / เทรนออนไลน์ / เทรนออนไซด์) */
  group?: string;
  /** ชื่อสั้นบนแถบล่าง */
  short?: string;
  /** ไอคอน 3D ชุด CI (README 6.41) — เมนูของลูกค้า; "mark" = โลโก้ (หน้าแรก) และ "avatar" = ตัวลูกค้า (บัญชี) ใช้บนแถบล่างเท่านั้น */
  art?: NavArt;
}
export type NavArt = BrandIcon | "mark" | "avatar";
const is3d = (a?: NavArt): a is BrandIcon => !!a && a !== "mark" && a !== "avatar";

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => {
    const isZoneRoot = href.split("/").filter(Boolean).length === 1;
    return isZoneRoot ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  };
}

function Count({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span className="num min-w-5 rounded-full bg-red px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function SideNav({ items }: { items: NavItem[] }) {
  const isActive = useIsActive();
  const shown = items.filter((i) => i.desktop !== false);
  // a long menu (a client who trains online and at the gym) sits a little tighter so it fits the screen
  const dense = shown.length > 14;
  // the client's menus carry the 3D icons, each on a small light tile so it reads on the navy menu; other roles keep line icons
  const rich = shown.some((i) => is3d(i.art));
  return (
    <nav className={`${dense ? "mt-5" : "mt-8"} -mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1 pb-2`} aria-label="เมนูหลัก">
      {shown.map((item, i) => {
        const Icon = ICONS[item.icon];
        const active = isActive(item.href);
        const head = item.group && item.group !== shown[i - 1]?.group;
        return (
          <div key={item.href} className="contents">
            {head && <p className={`px-3 ${dense ? "pt-2" : "pt-3"} pb-1 text-[11px] font-semibold tracking-wide text-nav-muted`}>{item.group}</p>}
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 ${dense ? "py-1.5" : "py-2.5"} text-[15px] transition-colors ${
                active ? "bg-nav-active font-medium text-nav-active-fg" : "text-nav-fg hover:bg-white/5 hover:text-white"
              }`}
            >
              {rich ? (
                is3d(item.art)
                  ? <span className={`icon-tile grid shrink-0 place-items-center rounded-[9px] ${dense ? "-my-0.5 size-7" : "-my-1 size-[30px]"}`}><Icon3D name={item.art} size={dense ? 22 : 24} /></span>
                  : <span className={`grid shrink-0 place-items-center ${dense ? "w-7" : "w-[30px]"}`}><Icon size={18} aria-hidden /></span>
              ) : <Icon size={18} aria-hidden />}
              <span className="flex-1">{item.label}</span>
              <Count n={item.badge} />
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

// แถบล่างใช้ไอคอนเส้นทุกช่อง (ตามที่ใช้มาก่อน) ไอคอน 3D อยู่แค่เมนูด้านข้าง (README 6.41)
// `line` (the V5 line icons) was taken back out in 6.60; still accepted so the layouts don't change
export function BottomNav({ items }: { items: NavItem[]; name?: string; line?: boolean }) {
  const isActive = useIsActive();
  const visible = items.filter((i) => i.mobile !== false).slice(0, 5);
  return (
    <nav
      aria-label="เมนูหลัก"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}>
        {visible.map((item) => {
          const Icon = ICONS[item.icon];
          const active = isActive(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${active ? "text-brand-ink" : "text-muted"}`}
              >
                <Icon size={22} strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                <span className="whitespace-nowrap">{item.short ?? item.label}</span>
                {item.badge ? <span className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-red" /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
