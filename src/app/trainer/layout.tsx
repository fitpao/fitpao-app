import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { unreadNotices } from "@/components/onsite/notices";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/shell/app-shell";
import { loadGuide } from "@/lib/guide-data";
import { GuideSpotlight } from "@/components/guide/guide-spotlight";
import type { NavItem } from "@/components/shell/nav";
import { avatarSrc } from "@/lib/avatar";

export default async function TrainerLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireRole("trainer");
  const supabase = await createClient();

  // RLS จำกัดให้เห็นเฉพาะข้อมูลของลูกค้าตัวเองอยู่แล้ว จึง count ได้ตรง ๆ
  const [pendingForms, unread, guide, decisions, priceNews] = await Promise.all([
    supabase.from("form_checks").select("id", { count: "exact", head: true }).eq("status", "pending"),
    // unread in the online chats and the ones at the gym (README 6.45; gym_messages: 0 before that SQL is run)
    Promise.all([
      supabase.from("messages").select("id", { count: "exact", head: true }).neq("sender_id", profile.id).is("read_at", null),
      supabase.from("gym_messages").select("id", { count: "exact", head: true }).neq("sender_id", profile.id).is("read_at", null),
    ]).then(([a, b]) => ({ count: (a.count ?? 0) + (b.error ? 0 : b.count ?? 0) })),
    loadGuide("trainer"),
    // the admin decided on a change to the profile or payout account and the trainer hasn't looked yet
    supabase.from("coach_profile_requests").select("id", { count: "exact", head: true }).in("kind", ["profile", "bank"]).in("status", ["approved", "rejected"]).is("seen_at", null),
    // …and on a price request (ราคาค่าเทรน)
    supabase.from("coach_profile_requests").select("id", { count: "exact", head: true }).in("kind", ["price", "online_price"]).in("status", ["approved", "rejected"]).is("seen_at", null),
  ]);

  const items: NavItem[] = [
    { href: "/trainer", label: "ลูกค้า", icon: "clients" },
    // สมาชิกของฉัน (README 6.71): packages the trainer sells outside the app
    { href: "/trainer/members", label: "สมาชิกของฉัน", short: "สมาชิก", icon: "packages", mobile: false },
    { href: "/trainer/form-checks", label: "ตรวจฟอร์ม", icon: "review", badge: pendingForms.count ?? 0 },
    { href: "/trainer/chat", label: "แชท", icon: "chat", badge: unread.count ?? 0 },
    // one wallet for online and ที่ยิม (README 6.32)
    { href: "/trainer/earnings", label: "กระเป๋ารายได้", short: "รายได้", icon: "earnings" },
    { href: "/trainer/profile", label: "โปรไฟล์ของฉัน", icon: "profile", mobile: false, badge: decisions.count ?? 0 },
    // every price in one place: online packages, ที่ยิม, travel (README 6.31–6.32)
    { href: "/trainer/prices", label: "ปรับราคา", icon: "price", mobile: false, badge: priceNews.count ?? 0 },
    { href: "/trainer/rank", label: "ระดับโค้ช", icon: "rank", mobile: false },
    // สมาชิกเทรนเนอร์ V2 (README 6.68): only while that switch is on (locked off until the policy is approved)
    ...((await getSwitches()).trainer_v2 ? [{ href: "/trainer/membership", label: "สมาชิกเทรนเนอร์", icon: "star", mobile: false } as NavItem] : []),
    { href: "/trainer/tools", label: "เครื่องมือ", icon: "tools", mobile: false },
    ...((await getSwitches()).onsite ? [{ href: "/trainer/onsite", label: "เทรนที่ยิม", icon: "workouts", mobile: false, badge: await unreadNotices(profile.id) } as NavItem] : []),
    ...((await getSwitches()).gyms ? [{ href: "/trainer/gyms", label: "ยิม", icon: "gyms", mobile: false } as NavItem] : []),
    { href: "/trainer/account", label: "บัญชี", icon: "account" },
  ];

  return (
    <AppShell items={items} name={profile.full_name} avatar={avatarSrc(profile.avatar_url)} roleLabel="เทรนเนอร์" homeHref="/trainer" accountHref="/trainer/account">
      {children}
      {/* ทัวร์โค้ช: tips next to the real buttons while the admin has the switch on */}
      {guide && !guide.hidden && <GuideSpotlight initial={guide} home="/trainer" />}
    </AppShell>
  );
}
