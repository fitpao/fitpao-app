import Link from "next/link";
import { unreadNotices } from "@/components/onsite/notices";
import { Bell, Building2, ChevronRight, ClipboardList, Dumbbell, FileText, Siren } from "lucide-react";
import { Icon3D, Mark, type BrandIcon } from "@/components/brand";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { byoConnected } from "@/lib/coach-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatThaiDate, formatTime, todayISO, toLocalISODate, weekDates } from "@/lib/dates";
import { getMembership, neverPaid, paidNow } from "@/lib/subscription";
import { loadSupps } from "@/lib/supps-data";
import { loadAthlete } from "@/lib/athlete-data";
import { athleteEnabled, getSwitches } from "@/lib/switches";
import { loadGuide } from "@/lib/guide-data";
import { guideVisible } from "@/lib/guide";
import { HEALTH_COLS, healthState, type HealthRow } from "@/lib/health-check";
import { packsOf, sessionsOf } from "@/lib/onsite-data";
import { sessionsLeft } from "@/lib/onsite";
import { livePack, planSide } from "@/lib/care";
import { clientBookings, kindsOn, listedProviders, referrals } from "@/lib/wellness-data";
import { aiSlots } from "@/lib/ai-images-data";
import { GuideCard } from "@/components/guide/guide-card";
import { InstallCard } from "@/components/pwa/install-app";
import { HomeDeals } from "@/components/promo/home-deals";
import { RenewCard } from "@/components/retention/renew-card";
import { reportPeriod, reportTitle } from "@/components/retention/report-view";
import { HealthNudge } from "@/components/onsite/health-check";
import { sumMacros } from "@/lib/nutrition";
import { dayScore } from "@/lib/online-day";
import { one } from "@/lib/one";
import { JoinTrainerForm } from "@/components/client/join-trainer-form";
import { Avatar } from "@/components/ui/misc";
import { AllServices, type ServiceItem } from "@/components/client/all-services";
import type { Meal, MealPlan, Message, Workout, WorkoutCheckin } from "@/types/db";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "หน้าแรก" };

type WeekWorkout = Workout & { workout_exercises: { id: string }[]; workout_checkins: WorkoutCheckin | WorkoutCheckin[] | null };

/**
 * เทรนออนไลน์ / เทรนออนไซด์: the two big cards under the banner (like a super-app's main services) —
 * a round 3D picture, the name in that side's colour, who and what's next.
 */
const TONES = {
  mine: { ring: "bg-surface-2", text: "text-ink", dot: "bg-muted" },
  brand: { ring: "bg-[linear-gradient(150deg,#f3efff,#e4dbff)]", text: "text-brand-ink", dot: "bg-brand" },
  navy: { ring: "bg-[linear-gradient(150deg,#f3efff,#dcd2f3)]", text: "text-navy", dot: "bg-navy" },
  green: { ring: "bg-[linear-gradient(150deg,#ecf8f1,#cdeedb)]", text: "text-green", dot: "bg-green" },
  teal: { ring: "bg-[linear-gradient(150deg,#eaf7f6,#c6e9e5)]", text: "text-[#0f766e]", dot: "bg-[#0f766e]" },
} as const;

/**
 * A big card under the banner: a small round 3D picture, the name in that side's colour, one line about today —
 * the size of a super-app's service cards (7-Eleven, Grab). wide: the only card (picture left, words right).
 */
function BigCard({ href, label, icon, tone, line1, line2, wide = false, art }: {
  href: string; label: string; icon: BrandIcon; tone: keyof typeof TONES; line1: string; line2?: string; wide?: boolean;
  /** an approved AI picture put in this card's place (README 6.48); none = the brand's 3D icon */
  art?: { src: string; alt: string };
}) {
  const t = TONES[tone];
  const pic = (size: number, className = "") => art ? <img src={art.src} alt="" width={size} height={size} className={`object-contain ${className}`} style={{ width: size, height: size }} /> : <Icon3D name={icon} size={size} className={className} />;
  const card = "rounded-[20px] border border-line bg-surface shadow-[var(--shadow-card)] transition-transform hover:-translate-y-0.5";
  if (wide) {
    return (
      <section aria-label={label} className="min-w-0">
        <Link href={href} className={`flex items-center gap-3 px-4 py-3 ${card}`}>
          <span className={`grid size-[52px] shrink-0 place-items-center rounded-full ${t.ring}`}>{pic(38)}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={`font-display text-[17px] leading-tight font-bold ${t.text}`}>{label}</span>
            <span className="truncate text-[14px] font-semibold">{line1}</span>
            {line2 && <span className="truncate text-[12px] text-muted">{line2}</span>}
          </span>
          <ChevronRight size={20} className="shrink-0 text-muted" aria-hidden />
        </Link>
      </section>
    );
  }
  return (
    <section aria-label={label} className="min-w-0">
      <Link href={href} className={`flex h-full flex-col items-center gap-1 px-1.5 pt-3 pb-2.5 text-center md:gap-1.5 md:px-3 md:pt-4 md:pb-3.5 ${card}`}>
        <span className={`grid size-[52px] place-items-center rounded-full md:size-[64px] ${t.ring}`}>
          {pic(38, "md:!size-[48px]")}
        </span>
        <span className={`w-full truncate font-display text-[15px] leading-tight font-bold md:text-[17px] ${t.text}`}>{label}</span>
        <span className="flex w-full min-w-0 flex-col">
          <span className="truncate text-[12.5px] leading-snug font-semibold md:text-[14px]">{line1}</span>
          {line2 && <span className="hidden truncate text-[12px] text-muted md:block">{line2}</span>}
        </span>
      </Link>
    </section>
  );
}

/** one menu item. badge: a red number, only for something to do (reply, confirm, renew, see a doctor); dot: something new to look at */
interface MenuItem { href: string; label: string; icon: BrandIcon | "goal"; badge?: number; dot?: boolean }
interface MenuGroup { key: string; title: string; tone: keyof typeof TONES; items: MenuItem[]; link?: { href: string; label: string } }

/** every icon of every group in one list (the same page once), then each side's coach profile */
function oneGrid(groups: MenuGroup[]): ServiceItem[] {
  const out: ServiceItem[] = [];
  for (const g of groups) for (const i of g.items) if (!out.some((o) => o.href === i.href)) out.push({ href: i.href, label: i.label, icon: i.icon, badge: i.badge, dot: i.dot });
  // the coach's page: named by role, not by person, so the tile reads the same when the trainer changes (it always opens the current one)
  const links = groups.filter((g) => g.link).map((g) => ({ key: g.key, ...g.link! })).filter((l, i, a) => a.findIndex((x) => x.href === l.href) === i);
  for (const l of links) {
    const label = links.length === 1 ? "เทรนเนอร์\nของฉัน" : l.key === "gym" ? "เทรนเนอร์\nที่ยิม" : "เทรนเนอร์\nออนไลน์";
    if (!out.some((o) => o.href === l.href)) out.push({ href: l.href, label, icon: "idcard", hint: l.label.replace(/^โปรไฟล์/, "") });
  }
  return out;
}

function MenuTile({ s }: { s: MenuItem }) {
  return (
    <Link href={s.href} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-0.5 py-1.5 text-center">
      <span className="icon-tile relative grid size-14 place-items-center rounded-[18px] transition-transform group-hover:-translate-y-0.5">
        {s.icon === "goal" ? <Mark size={32} /> : <Icon3D name={s.icon} size={40} />}
        {s.badge ? (
          <span className="num absolute -top-1.5 -right-1.5 min-w-5 rounded-full border-2 border-surface bg-red px-1 text-center text-[11px] leading-4 font-semibold text-on-accent">
            {s.badge > 9 ? "9+" : s.badge}<span className="sr-only"> ต้องทำ</span>
          </span>
        ) : s.dot ? <span className="absolute top-0 right-0 size-3 rounded-full bg-brand ring-2 ring-surface"><span className="sr-only">มีของใหม่</span></span> : null}
      </span>
      <span className="max-w-full overflow-hidden text-[11px] leading-tight font-semibold tracking-[-0.01em] text-ellipsis whitespace-nowrap min-[380px]:text-[11.5px]">{s.label}</span>
    </Link>
  );
}

/**
 * The menu, one card in parts: ของฉัน (shared by both ways of training), then เทรนออนไลน์ and เทรนออนไซด์ — each only
 * when the client has bought it. Five to a row, most used first; nothing hidden behind a swipe.
 */
function Menu({ groups }: { groups: MenuGroup[] }) {
  return (
    <nav aria-label="เมนู" className="divide-y divide-line rounded-[20px] border border-line bg-surface px-2 shadow-[var(--shadow-card)] md:px-4">
      {groups.map((g) => (
        <section key={g.key} aria-label={`เมนู${g.title}`} className="py-3">
          <div className="mb-1 flex items-center gap-2 px-2">
            <span className={`size-2.5 rounded-full ${TONES[g.tone].dot}`} aria-hidden />
            <h2 className={`text-[15px] font-bold ${TONES[g.tone].text}`}>{g.title}</h2>
            {g.link && <Link href={g.link.href} className="ml-auto inline-flex items-center gap-0.5 text-[13px] font-medium text-muted hover:text-ink">{g.link.label}<ChevronRight size={14} aria-hidden /></Link>}
          </div>
          <ul className="grid grid-cols-5 gap-y-1 md:flex md:flex-wrap md:gap-x-2">
            {g.items.map((s) => <li key={s.href} className="min-w-0 md:w-24"><MenuTile s={s} /></li>)}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/**
 * One home for both ways of training (README 6.26, 6.28): under the banner big cards for the ways of training the client
 * has bought (เทรนออนไลน์, เทรนออนไซด์ — each with today's workout or session) plus หาเทรนเนอร์; then the menu in parts:
 * ของฉัน (assessment and PAR-Q+, meals, body, supplements: the same for every trainer) and one part per way of training
 * bought; then what needs attention and today. A way of training not bought doesn't show; red numbers only for a to-do.
 */
export default async function ClientHome({ searchParams }: { searchParams: Promise<{ intake?: string }> }) {
  const { intake: intakeFlag } = await searchParams;
  const profile = await requireRole("client");
  const supabase = await createClient();
  const today = todayISO();
  const week = weekDates(today);
  const sw = await getSwitches();
  const now = Date.now();

  const [coach, member, workoutsRes, mealsRes, planRes, logsRes, reportRes, doneRes, bodyRes, intakeRes, supps, packs, sessions] = await Promise.all([
    getMyCoach(profile.id),
    getMembership(supabase, profile.id),
    supabase.from("workouts").select("*, workout_exercises(id), workout_checkins(*)").eq("client_id", profile.id).gte("scheduled_date", week[0]).lte("scheduled_date", week[6]).order("position"),
    supabase.from("meals").select("*").eq("client_id", profile.id).eq("scheduled_date", today),
    supabase.from("meal_plans").select("*").eq("client_id", profile.id).lte("start_date", today).gte("end_date", today).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("meal_logs").select("meal_id").eq("client_id", profile.id).eq("log_date", today),
    supabase.from("progress_reports").select("id, month_no, period_start, period_end").eq("client_id", profile.id).is("read_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("workout_checkins").select("workout_id", { count: "exact", head: true }).eq("client_id", profile.id),
    supabase.from("body_logs").select("weight_kg, log_date").eq("client_id", profile.id).order("log_date"),
    supabase.from("client_intakes").select(HEALTH_COLS).eq("client_id", profile.id).maybeSingle(),
    loadSupps(supabase, profile.id, today),
    sw.onsite ? packsOf({ client: profile.id }) : Promise.resolve([]),
    sw.onsite ? sessionsOf({ client: profile.id }, new Date(now - 3 * 3600_000).toISOString(), 20) : Promise.resolve([]),
  ]);
  const athlete = (await athleteEnabled()) && member.current?.package.tier === "athlete";
  const [coachMsg, ath] = await Promise.all([
    coach
      ? supabase.from("messages").select("*").eq("relationship_id", coach.id).neq("sender_id", profile.id).is("read_at", null).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    athlete ? loadAthlete(supabase, profile.id, today) : Promise.resolve(null),
  ]);

  const health = intakeRes.data as unknown as HealthRow | null;
  const hs = healthState(health);
  const unreadMsgs = (coachMsg.data ?? []) as Message[];
  const unreadReport = reportRes.data as { id: string; month_no: number; period_start: string; period_end: string } | null;
  const weights = (bodyRes.data ?? []) as { weight_kg: number; log_date: string }[];
  const weightDelta = weights.length > 1 ? Number(weights.at(-1)!.weight_kg) - Number(weights[0].weight_kg) : null;
  const workouts = (workoutsRes.data ?? []) as WeekWorkout[];
  const todays = workouts.filter((w) => w.scheduled_date === today);
  const training = todays.find((w) => !w.is_rest_day);
  const trainingDone = training ? !!one(training.workout_checkins) : false;
  const meals = (mealsRes.data ?? []) as Meal[];
  const plan = planRes.data as MealPlan | null;
  const planned = sumMacros(meals);
  const firstName = profile.full_name.split(" ")[0] || "";
  const suppLeft = supps.todayItems.filter((i) => !i.taken).length;
  const redAlerts = ath?.alerts.filter((a) => a.tone === "red") ?? [];
  const todayLogs = (logsRes.data ?? []) as { meal_id: string | null }[];
  const photos = todayLogs.length;
  // the online card: how far today is (README 6.40: the card opens /client/online, the day at a glance, no ads)
  const planMeals = plan ? meals.filter((m) => m.meal_plan_id === plan.id) : meals;
  const day = dayScore({
    train: training ? { done: trainingDone } : null,
    meals: { planned: planMeals.length, sent: planMeals.filter((m) => todayLogs.some((l) => l.meal_id === m.id)).length },
    supps: { due: supps.todayItems.length, taken: supps.todayItems.length - suppLeft },
  });

  // at the gym
  const live = packs.filter((k) => livePack(k, today));
  const left = live.reduce((n, k) => n + sessionsLeft(k, k.used), 0);
  // a monthly plan (README 6.34) has no count: "เหมาเดือน · นัดเลย" instead of a number
  const monthlyLive = live.some((k) => k.kind === "monthly");
  const upcoming = sessions.filter((s) => s.status === "booked").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const gymToday = upcoming.filter((s) => toLocalISODate(s.starts_at) === today);
  const nextGym = upcoming[0];
  const gymTrainers = [...new Set(live.map((k) => k.trainer?.full_name).filter(Boolean))] as string[];
  const gymFirst = live[0]?.trainer?.full_name.split(" ")[0] ?? "";
  const hasGym = packs.length > 0 || sessions.length > 0;

  // who wrote the meal plan (the online coach, or a trainer at the gym: README 6.26)
  const plannerName = plan
    ? plan.trainer_id === coach?.trainer_id
      ? coach.trainer.full_name
      : packs.find((k) => k.trainer_id === plan.trainer_id)?.trainer?.full_name
        ?? ((await createAdminClient().from("profiles").select("full_name").eq("id", plan.trainer_id).maybeSingle()).data?.full_name as string | undefined)
    : null;
  const side = plan ? planSide(plan.trainer_id, coach?.trainer_id) : null;
  const intakeTodo = !hs.done || hs.asked || hs.expired || hs.clearance || !health || health.status === "draft";

  // ทัวร์ลูกค้า (admin switch): the getting-started card replaces the plain assessment reminder while it shows
  const guide = await loadGuide("client");
  const guideOn = guideVisible(guide);
  const when = (iso: string) => `${toLocalISODate(iso) === today ? "วันนี้" : formatThaiDate(toLocalISODate(iso), "dayMonth")} ${formatTime(iso)}`;

  // which ways of training the client has bought: only those show (finding a trainer stays: that's how they buy one)
  const online = !!coach;
  // online coaching starts after buying a package: before that only chat and the packages show on that side
  const byo = online ? await byoConnected(supabase, profile.id) : false; // README 6.68
  const paid = paidNow(member) || byo;
  const never = online && neverPaid(member) && !byo;
  const gym = sw.onsite && hasGym;
  const canFind = sw.onsite && sw.find;
  const first = (n: string | null | undefined) => n?.split(" ")[0] ?? "";
  const gymIds = [...new Set(live.map((k) => k.trainer_id))];

  // forms the trainer asked to fill in (README 6.71): on top of the home page until done
  const { data: openFormRows, error: openFormErr } = await supabase.from("client_forms").select("id, title, need_sign, trainer:profiles!client_forms_trainer_id_fkey(full_name)").eq("client_id", profile.id).eq("status", "sent").order("sent_at", { ascending: false }).limit(5);
  const openForms = (openFormErr ? [] : openFormRows ?? []) as unknown as { id: string; title: string; need_sign: boolean; trainer: { full_name: string } | { full_name: string }[] | null }[];
  const bellCount = openForms.length + (await unreadNotices(profile.id));
  // the menu: ของฉัน (both sides), then each side the client has, most used first. Red numbers only for a to-do.
  const groups: MenuGroup[] = [
    { key: "mine", title: "ของฉัน", tone: "mine", items: [
      { href: "/client/intake", label: "แบบประเมิน", icon: "assessment", badge: intakeTodo ? 1 : 0 },
      { href: "/client/meals", label: "อาหาร", icon: "meal" },
      { href: "/client/body", label: "ร่างกาย", icon: "body" },
      // everything bought in the app: gym passes and memberships, packs with trainers, the online package (README 6.50)
      { href: "/client/wallet", label: "กระเป๋า", icon: "wallet" },
      // forms, receipts and packages from trainers; ask for a receipt / tax invoice (README 6.71)
      { href: "/client/forms", label: "เอกสาร", icon: "results", badge: openForms.length },
      // อาหารเสริม: one list for both sides (the online coach or the trainer at the gym recommends, both see it)
      { href: "/client/supplements", label: "อาหารเสริม", icon: "supplement", dot: suppLeft > 0 },
      ...(athlete ? [{ href: "/client/athlete", label: "ผลตรวจ", icon: "results", badge: (ath?.openAsks ?? 0) + redAlerts.length } as MenuItem] : []),
    ] },
    ...(online ? [{ key: "online", title: "เทรนออนไลน์", tone: "brand", link: { href: `/coach/${coach!.trainer_id}`, label: `โปรไฟล์${first(coach!.trainer.full_name)}` }, items: never ? [
      { href: "/client/billing", label: "เลือกแพ็กเกจ", icon: "package", badge: 1 },
      { href: "/client/chat", label: "แชท", icon: "chat", badge: unreadMsgs.length },
    ] : [
      { href: "/client/workouts", label: "ฝึก", icon: "workout" },
      { href: "/client/chat", label: "แชท", icon: "chat", badge: unreadMsgs.length },
      { href: "/client/form-check", label: "ตรวจฟอร์ม", icon: "formcheck" },
      { href: "/client/billing", label: "แพ็กเกจ", icon: "package", badge: member.renewDue || member.expired ? 1 : 0 },
      { href: "/client/reports", label: "สรุปรายเดือน", icon: "chart", dot: !!unreadReport },
    ] } as MenuGroup] : []),
    ...(gym ? [{ key: "gym", title: "เทรนออนไซด์", tone: "navy", link: gymIds.length === 1 ? { href: `/coach/${gymIds[0]}`, label: `โปรไฟล์${first(gymTrainers[0])}` } : undefined, items: [
      { href: "/client/onsite", label: "นัดของฉัน", icon: "calendar" },
      ...(sw.gyms ? [{ href: "/client/gyms", label: "ยิมพาร์ทเนอร์", icon: "gym" }] : []),
      ...(sw.quests ? [{ href: "/client/quests", label: "ภารกิจ", icon: "quest" }] : []),
      ...(sw.ads ? [{ href: "/client/deals", label: "ดีลพิเศษ", icon: "promo" }] : []),
    ] } as MenuGroup] : []),
  ];

  // the big cards: today on each side the client has, and finding a trainer near you
  const findCount = canFind
    ? (await createAdminClient().from("onsite_profiles").select("trainer_id", { count: "exact", head: true }).eq("listed", true).eq("id_status", "verified")).count ?? 0
    : 0;
  const onLine1 = never ? "เลือกแพ็กเกจเพื่อเริ่ม" : !paid ? "แพ็กเกจหมดแล้ว · ต่ออายุ" : day.total ? (day.done === day.total ? "วันนี้ทำครบแล้ว" : `วันนี้ทำแล้ว ${day.done}/${day.total}`) : !todays.length ? "วันนี้ไม่มีโปรแกรม" : !training ? "วันนี้พัก" : `วันนี้: ${training.title}`;
  const onLine2 = paid && member.current ? `${first(coach?.trainer.full_name)} · เหลือ ${member.daysLeft} วัน` : first(coach?.trainer.full_name);
  const offLine1 = gymToday[0] ? `วันนี้ ${formatTime(gymToday[0].starts_at)}` : nextGym ? `นัด ${when(nextGym.starts_at)}` : monthlyLive ? "เหมาเดือน · นัดเลย" : left ? `เหลือ ${left} ครั้ง · นัดเลย` : "แพ็กหมดแล้ว · ซื้อเพิ่ม";
  const offLine2 = gymTrainers.map(first).join(", ") || "เทรนที่ยิม";
  // Wellness (README 6.46): a big card while any kind is switched on — my next visit, a trainer's referral to agree to, or what's there
  const wKinds = await kindsOn();
  const wellness = wKinds.length > 0;
  const [wMine, wRefs, wShops] = wellness ? await Promise.all([clientBookings(profile.id), referrals({ client: profile.id }), listedProviders(wKinds)]) : [[], [], []];
  const wNext = wMine.filter((b) => b.status === "booked" && Date.parse(b.starts_at) > Date.now()).at(-1);
  const wAsk = wRefs.filter((r) => r.status === "asked").length;
  const wLine1 = wAsk ? `เทรนเนอร์แนะนำ ${wAsk} ที่` : wNext ? `นัด ${when(wNext.starts_at)}` : `${wShops.length} ร้านที่ตรวจแล้ว`;
  const wLine2 = wAsk ? "กดดูและยินยอม" : wNext ? wNext.provider?.name ?? "" : "จองในแอป จ่ายที่ร้าน";
  const cards = [online, gym, canFind, wellness].filter(Boolean).length;
  // approved AI pictures the team put in places on this page (README 6.48); empty = the page as before
  const ai = await aiSlots();

  return (
    <div className="flex flex-col gap-5">
      {/* banner: the kids picture, whole and full width (README 6.73); only the bell on it */}
      <section className="fp-kids -mx-4 -mt-5 md:mx-0 md:mt-0">
        <div className="fp-kids-top flex items-start justify-end gap-3">
          {/* no words on the picture (README 6.73); the greeting stays for screen readers */}
          <h1 className="sr-only">สวัสดี {firstName}</h1>
          {/* the bell: forms to fill in + unread notices (README 6.71) */}
          <Link href="/client/notices" aria-label={bellCount ? `การแจ้งเตือน ${bellCount} รายการ` : "การแจ้งเตือน"} className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/15 text-white ring-1 ring-white/20 hover:bg-white/25">
            <Bell size={22} aria-hidden />
            {bellCount > 0 && <span className="num absolute -top-1 -right-1 grid h-[19px] min-w-[19px] place-items-center rounded-full border-2 border-[#521a97] bg-red px-1 text-[11px] font-bold text-white" aria-hidden>{bellCount > 9 ? "9+" : bellCount}</span>}
          </Link>
        </div>
        <div className="fp-kids-img">
          {/* eslint-disable-next-line @next/next/no-img-element -- a plain picture at its own height; next/image adds nothing here */}
          <img src="/brand/v5/hero-kids-1280.webp" srcSet="/brand/v5/hero-kids-800.webp 800w, /brand/v5/hero-kids-1280.webp 1280w, /brand/v5/hero-kids-1600.webp 1600w" sizes="(min-width: 1024px) 960px, 100vw" alt="" width={1280} height={720} fetchPriority="high" />
        </div>
      </section>

      {/* big cards over the bottom of the banner: only the ways of training the client has, plus finding a trainer */}
      {cards > 0 && (
        <div className={`-mt-[64px] md:-mt-24 ${cards === 4 ? "no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0" : cards === 3 ? "grid grid-cols-3 gap-2.5 md:gap-4" : cards === 2 ? "grid grid-cols-2 gap-3 md:gap-4" : "grid grid-cols-1"}`}>
          {[
            online && <BigCard key="on" art={ai["home.service.online"]} wide={cards === 1} href={paid ? "/client/online" : "/client/billing"} label="เทรนออนไลน์" icon="workout" tone="brand" line1={onLine1} line2={onLine2} />,
            gym && <BigCard key="off" art={ai["home.service.onsite"]} wide={cards === 1} href="/client/onsite" label="เทรนออนไซด์" icon="gym" tone="navy" line1={offLine1} line2={offLine2} />,
            // หาเทรนเนอร์: trainers near you who take bookings (at the gym or coming to you)
            canFind && <BigCard key="find" art={ai["home.service.find"]} wide={cards === 1} href="/client/find" label="หาเทรนเนอร์" icon="find" tone="green" line1={findCount ? `พร้อมรับ ${findCount} คน` : "เทรนเนอร์ใกล้คุณ"} line2="มาหาที่บ้านหรือที่ยิม" />,
            // Wellness: physio, diet, massage, yoga
            wellness && <BigCard key="well" art={ai["home.service.wellness"]} wide={cards === 1} href="/client/wellness" label="Wellness" icon="wellness" tone="teal" line1={wLine1} line2={wLine2} />,
          ].filter(Boolean).map((c, i) => (cards === 4 ? <div key={i} className="w-[calc((100%-20px)/3.2)] shrink-0 snap-start md:w-auto">{c}</div> : c))}
        </div>
      )}

      {/* a banner the team made with AI and approved (README 6.48) */}
      {ai["home.banner"] && <img src={ai["home.banner"].src} alt={ai["home.banner"].alt} className="aspect-[3/1] w-full rounded-[20px] border border-line object-cover md:aspect-[4/1]" />}

      {/* the menu: ของฉัน, then each way of training the client has */}
      {/* the menu: one grid like a super-app (7-Eleven), or split by side when the admin turns หน้าแรกแยกหมวด on (README 6.61) */}
      {sw.home_groups ? <Menu groups={groups} /> : <AllServices items={oneGrid(groups)} />}
      {/* purchases still waiting for a transfer (README 6.63): the way back to pay or to see the slip being checked */}
      <WaitingTransfers userId={profile.id} />
      {!coach && (
        <div className="flex flex-col gap-2 rounded-[16px] border border-line bg-surface px-4 py-3.5">
          <p className="text-[15px] font-semibold">มีรหัสเชิญจากโค้ชออนไลน์?</p>
          <JoinTrainerForm />
        </div>
      )}

      <GuideCard state={guide} />
      <InstallCard />

      {/* what needs attention */}
      {intakeFlag === "sent" && <p role="status" className="rounded-[12px] bg-green-soft px-4 py-2.5 text-[15px] text-green">ส่งแบบประเมินแล้ว</p>}
      <HealthNudge row={health} back="/client" hasSession={upcoming.length > 0 || live.length > 0} />
      {(!health || health.status === "draft") && !guideOn && !(hasGym && !hs.done) && (
        <Link href="/client/intake" className="flex items-center gap-3 rounded-[12px] border border-brand/40 bg-brand-soft px-4 py-3.5">
          <ClipboardList size={22} className="shrink-0 text-brand-ink" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-brand-ink">{health?.health_done_at ? "อีกขั้นเดียว: ตั้งเป้าหมายและตารางฝึก" : "เริ่มต้น: ทำแบบประเมินสุขภาพและเป้าหมาย"}</span>
            <span className="block text-sm">ทำครั้งเดียว ใช้ทั้งเทรนออนไลน์และออนไซด์ เทรนเนอร์ใช้วางโปรแกรมและแผนอาหารให้คุณ</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-brand-ink" aria-hidden />
        </Link>
      )}
      {health?.status === "clearance" && !health.clearance_received_at && (
        <Link href="/client/intake" className="flex items-center gap-3 rounded-[12px] border border-red/40 bg-red-soft px-4 py-3.5">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">ต้องมีใบรับรองแพทย์ก่อนเริ่มฝึก</span>
            <span className="block text-sm">จากคำตอบแบบประเมิน ส่งใบรับรองให้โค้ชออนไลน์ หรือนำฉบับจริงให้เทรนเนอร์ที่ยิมดู แล้วเริ่มได้ทันที</span>
          </span>
          <ChevronRight size={18} className="shrink-0" aria-hidden />
        </Link>
      )}
      {redAlerts.length > 0 && (
        <Link href="/client/athlete" className="flex items-center gap-3 rounded-[12px] border border-red/40 bg-red-soft px-4 py-3.5">
          <Siren size={22} className="shrink-0 text-red" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-red">{redAlerts[0].title}</span>
            <span className="num block truncate text-sm">{redAlerts[0].detail}</span>
          </span>
          <ChevronRight size={18} className="shrink-0" aria-hidden />
        </Link>
      )}
      {unreadMsgs.length > 0 && coach && (
        <Link href="/client/chat" className="flex items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-3 hover:bg-surface-2">
          <Avatar name={coach.trainer.full_name} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-brand-ink">ข้อความใหม่จากโค้ช{unreadMsgs.length > 1 ? ` (${unreadMsgs.length})` : ""}</span>
            <span className="block truncate text-[15px]">{unreadMsgs[0].body ?? "ส่งรูปภาพ"}</span>
          </span>
          <span className="size-2.5 shrink-0 rounded-full bg-brand" aria-hidden />
        </Link>
      )}
      <RenewCard clientId={profile.id} member={member} workoutsDone={doneRes.count ?? 0} weightDelta={weightDelta} />
      {unreadReport && (
        <Link href={`/client/reports/${unreadReport.id}`} className="flex items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-3.5 hover:bg-surface-2">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"><FileText size={20} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-brand-ink">โค้ชส่งสรุปเดือนนี้มาแล้ว</span>
            <span className="block truncate text-[15px]">{reportTitle(unreadReport)} · {reportPeriod(unreadReport)}</span>
          </span>
          <ChevronRight size={18} className="shrink-0" aria-hidden />
        </Link>
      )}

      {/* today, both sides together */}
      <section aria-labelledby="today-h" className="flex flex-col gap-3">
        <h2 id="today-h" className="text-lg font-semibold">วันนี้ของคุณ</h2>
        <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${gymToday.length && (coach || training) ? "lg:grid-cols-3" : ""}`}>
          {gymToday.slice(0, 2).map((s) => (
            <Link key={s.id} href="/client/onsite" className="relative flex min-h-36 flex-col justify-between overflow-hidden rounded-[16px] bg-navy p-4 text-white">
              <Building2 size={96} className="absolute -right-4 -bottom-4 text-white/10" aria-hidden />
              <span className="text-sm text-white/85">เทรนออนไซด์วันนี้</span>
              <span>
                <span className="num block font-display text-3xl font-semibold">{formatTime(s.starts_at)}</span>
                <span className="mt-1 flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm text-white/85">{s.trainer?.full_name ?? "เทรนเนอร์"} · {s.pack?.place_label ?? s.gym?.name ?? ""}</span>
                  <span className="btn-3d inline-flex h-10 shrink-0 items-center gap-1 rounded-full px-4 font-display text-[15px] font-semibold">{s.checked_in_at ? "กำลังเทรน" : "เช็คอิน"} <ChevronRight size={16} aria-hidden /></span>
                </span>
              </span>
            </Link>
          ))}
          {(coach || training) && (training ? (
            <Link href={`/client/workouts?date=${today}`} className="hero relative flex min-h-36 flex-col justify-between overflow-hidden rounded-[16px] p-4">
              <Dumbbell size={96} className="absolute -right-4 -bottom-4 rotate-[-20deg] text-white/10" aria-hidden />
              <span className="text-sm text-white/85">โปรแกรมออนไลน์วันนี้</span>
              <span>
                <span className="block truncate font-display text-2xl font-semibold">{training.title || "Workout"}</span>
                <span className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-sm text-white/85">{training.workout_exercises.length} ท่า</span>
                  <span className={`inline-flex h-10 items-center gap-1 rounded-full px-4 font-display text-[15px] font-semibold ${trainingDone ? "bg-white/20" : "btn-3d"}`}>
                    {trainingDone ? "ฝึกเสร็จแล้ว" : "เริ่มฝึก"} <ChevronRight size={16} aria-hidden />
                  </span>
                </span>
              </span>
            </Link>
          ) : (
            <div className="flex min-h-36 flex-col justify-between rounded-[16px] border border-line bg-surface p-4">
              <span className="text-sm text-muted">โปรแกรมออนไลน์วันนี้</span>
              <span>
                <span className="block font-display text-xl font-semibold">{todays.length ? "วันพัก" : "ไม่มีโปรแกรม"}</span>
                <span className="block text-sm text-muted">{todays.length ? todays[0].notes ?? "ฟื้นตัว ยืดเหยียด เดินเบา ๆ" : "รอโค้ชจัดโปรแกรม"}</span>
              </span>
            </div>
          ))}
          <Link href="/client/meals" className="flex min-h-36 flex-col justify-between rounded-[16px] border border-[#ffd9c9] p-4 hover:brightness-[1.01]" style={{ background: "linear-gradient(150deg,#fff6f2,#ffe3d8)" }}>
            <span className="flex items-start justify-between text-sm text-ink/80">
              อาหารวันนี้
              <Icon3D name="meal" size={56} className="-mt-1 -mr-1" />
            </span>
            {plan ? (
              <span>
                <span className="num block font-display text-2xl font-semibold">
                  {(plan.target_calories ?? Math.round(planned.calories)).toLocaleString("th-TH")} <span className="text-base font-normal text-ink/80">kcal</span>
                </span>
                <span className="num block text-sm text-ink/80">
                  P {Math.round(Number(plan.target_protein_g ?? planned.protein_g))} · C {Math.round(Number(plan.target_carbs_g ?? planned.carbs_g))} · F {Math.round(Number(plan.target_fat_g ?? planned.fat_g))} g · ส่งรูปแล้ว {photos}/{meals.length}
                </span>
                {plannerName && <span className="block text-xs text-ink/70">แผนจาก{plannerName.split(" ")[0]} ({side === "online" ? "เทรนออนไลน์" : "เทรนออนไซด์"})</span>}
              </span>
            ) : (
              <span className="text-[15px] text-ink/80">{coach || live.length ? `ยังไม่มีแผนอาหารวันนี้ ${coach && member.current ? "โค้ชออนไลน์" : gymFirst || "เทรนเนอร์"}จะจัดให้` : "ยังไม่มีแผนอาหาร ส่งรูปที่กินได้เลย"}</span>
            )}
          </Link>
        </div>
      </section>

      <HomeDeals clientId={profile.id} />
    </div>
  );
}
