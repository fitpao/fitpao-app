import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { byoConnected } from "@/lib/coach-access";
import { getMembership } from "@/lib/subscription";
import { athleteEnabled, getSwitches } from "@/lib/switches";
import { unreadNotices } from "@/components/onsite/notices";
import { loadGuide } from "@/lib/guide-data";
import { GuideSpotlight } from "@/components/guide/guide-spotlight";
import { AppShell } from "@/components/shell/app-shell";
import type { NavItem } from "@/components/shell/nav";
import { OnlineBanner } from "@/components/client/online-banner";
import { packsOf } from "@/lib/onsite-data";
import { clientTabs } from "@/lib/care";
import { neverPaid } from "@/lib/subscription";
import { avatarSrc } from "@/lib/avatar";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const coach = await getMyCoach(profile.id);

  const [unread, member, unreadReports, openAsks, guide] = await Promise.all([
    coach
      ? supabase
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("relationship_id", coach.id)
          .neq("sender_id", profile.id)
          .is("read_at", null)
      : Promise.resolve({ count: 0 }),
    getMembership(supabase, profile.id),
    supabase.from("progress_reports").select("id", { count: "exact", head: true }).eq("client_id", profile.id).is("read_at", null),
    supabase.from("med_notes").select("id", { count: "exact", head: true }).eq("client_id", profile.id).eq("ask", true).is("resolved_at", null),
    loadGuide("client"),
  ]);
  // unread at the gym too (README 6.45; 0 before that SQL is run)
  const gymUnread = await supabase.from("gym_messages").select("id", { count: "exact", head: true }).neq("sender_id", profile.id).is("read_at", null).then((r) => (r.error ? 0 : r.count ?? 0));
  const athlete = (await athleteEnabled()) && member.current?.package.tier === "athlete";
  // a client connected to their coach as the coach's own client (BYO, README 6.68) needs no package for online coaching
  const byo = coach ? await byoConnected(supabase, profile.id) : false;
  const never = neverPaid(member) && !byo;
  const renewBadge = !byo && (member.renewDue || member.expired) ? 1 : 0;
  const sw = await getSwitches();
  // เอกสารจากเทรนเนอร์ (README 6.67): only once a trainer has sent a form or a receipt; the badge is forms still to fill
  const [openForms, anyForm, anyReceipt, anyOwn] = await Promise.all([
    supabase.from("client_forms").select("id", { count: "exact", head: true }).eq("client_id", profile.id).eq("status", "sent"),
    supabase.from("client_forms").select("id", { count: "exact", head: true }).eq("client_id", profile.id),
    supabase.from("trainer_receipts").select("id", { count: "exact", head: true }).eq("client_id", profile.id),
    supabase.from("own_packs").select("id", { count: "exact", head: true }).eq("client_id", profile.id),
  ]);
  const papers = (anyForm.error ? 0 : anyForm.count ?? 0) + (anyReceipt.error ? 0 : anyReceipt.count ?? 0) + (anyOwn.error ? 0 : anyOwn.count ?? 0);
  // one menu for both ways of training (README 6.26): ของฉัน is shared; the phone bar shows what this client uses
  const [packs, gymNotices] = sw.onsite ? await Promise.all([packsOf({ client: profile.id }), unreadNotices(profile.id)]) : [[], 0];
  const gym = sw.onsite && packs.length > 0;
  const tabs = new Set(clientTabs({ online: !!coach, gym: packs.length > 0, onsite: sw.onsite, find: sw.find }));
  const MINE = "ของฉัน", ONLINE = "เทรนออนไลน์", GYM = "เทรนออนไซด์";
  const all: NavItem[] = [
    { href: "/client", label: "หน้าแรก", icon: "home", art: "mark", badge: renewBadge + (unreadReports.count ?? 0) + (openAsks.count ?? 0) },
    { href: "/client/intake", label: "แบบประเมิน", icon: "goal", group: MINE },
    { href: "/client/meals", label: "อาหาร", icon: "meals", art: "meal", group: MINE },
    { href: "/client/body", label: "สัดส่วนร่างกาย", short: "ร่างกาย", icon: "body", art: "body", group: MINE },
    { href: "/client/supplements", label: "อาหารเสริม", icon: "supps", art: "supplement", group: MINE },
    // everything bought in the app: gym passes and memberships, packs with trainers, the online package (README 6.50)
    { href: "/client/wallet", label: "กระเป๋าของฉัน", short: "กระเป๋า", icon: "wallet", art: "wallet", group: MINE },
    ...(papers ? [{ href: "/client/forms", label: "เอกสารจากเทรนเนอร์", short: "เอกสาร", icon: "reports", group: MINE, badge: openForms.error ? 0 : openForms.count ?? 0 } as NavItem] : []),
    // เฟส 4 Wellness (README 6.46): while any kind is switched on
    ...(["physio", "diet", "massage", "yoga"].some((k) => sw[`wellness_${k}` as keyof typeof sw]) ? [{ href: "/client/wellness", label: "Wellness", icon: "health", group: MINE } as NavItem] : []),
    ...(athlete ? [{ href: "/client/athlete", label: "สุขภาพนักกีฬา", icon: "athlete", art: "results", badge: openAsks.count ?? 0, group: MINE } as NavItem] : []),
    // a way of training the client hasn't bought doesn't show (finding a trainer or a gym stays: that's how they buy one)
    // before the first package: the program page (it says to choose a package), chat and the packages
    ...(coach ? [
      // วันนี้: the day at a glance (README 6.40), once there's a package
      ...(never ? [] : [{ href: "/client/online", label: "วันนี้", icon: "today", group: ONLINE } as NavItem]),
      { href: "/client/workouts", label: "ฝึก", icon: "workouts", art: "workout", group: ONLINE },
      { href: "/client/chat", label: gym ? "แชท" : "แชทโค้ช", short: "แชท", icon: "chat", art: "chat", badge: (unread.count ?? 0) + gymUnread, group: ONLINE },
      ...(never ? [] : [
        { href: "/client/form-check", label: "ตรวจฟอร์ม", icon: "video", art: "formcheck", group: ONLINE },
        { href: "/client/reports", label: "สรุปรายเดือน", icon: "reports", art: "chart", badge: unreadReports.count ?? 0, group: ONLINE },
      ]),
      { href: "/client/billing", label: never ? "เลือกแพ็กเกจ" : "แพ็กเกจออนไลน์", icon: "billing", art: "package", badge: renewBadge || (never ? 1 : 0), group: ONLINE },
    ] as NavItem[] : []),
    ...(gym ? [{ href: "/client/onsite", label: "นัดเทรนที่ยิม", short: "นัดที่ยิม", icon: "calendar", art: "calendar", badge: gymNotices, group: GYM } as NavItem] : []),
    // a client who trains only at the gym chats with their trainer there (README 6.45)
    ...(gym && !coach ? [{ href: "/client/chat", label: "แชทเทรนเนอร์", short: "แชท", icon: "chat", art: "chat", badge: gymUnread, group: GYM } as NavItem] : []),
    ...(sw.onsite && sw.find ? [{ href: "/client/find", label: "หาเทรนเนอร์", icon: "search", art: "find", group: GYM } as NavItem] : []),
    ...(sw.gyms ? [{ href: "/client/gyms", label: "ยิมพาร์ทเนอร์", icon: "gyms", art: "gym", group: GYM } as NavItem] : []),
    ...(gym && sw.quests ? [{ href: "/client/quests", label: "ภารกิจ", icon: "quests", art: "quest", group: GYM } as NavItem] : []),
    ...(gym && sw.ads ? [{ href: "/client/deals", label: "ดีลพิเศษ", icon: "deals", art: "promo", group: GYM } as NavItem] : []),
    // the name at the bottom of the sidebar opens the account page
    { href: "/client/account", label: "บัญชี", icon: "account", art: "avatar", desktop: false },
  ];
  const items = all.map((i) => ({ ...i, mobile: tabs.has(i.href) }));

  // the online package banner shows on the online coaching pages only (OnlineBanner reads the path)
  const banner = member.current || member.next ? null : <OnlineBanner expired={member.expired} />;

  return (
    <AppShell items={items} name={profile.full_name} avatar={avatarSrc(profile.avatar_url)} roleLabel="ลูกค้า" homeHref="/client" accountHref="/client/account" banner={banner}>
      {children}
      {/* ทัวร์ลูกค้า: tips next to the real buttons while the admin has the switch on */}
      {guide && !guide.hidden && <GuideSpotlight initial={guide} home="/client" />}
    </AppShell>
  );
}
