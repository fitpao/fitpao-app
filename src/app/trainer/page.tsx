import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronRight, Search } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { addDays, formatDateTime, formatThaiDate, startOfWeek, todayISO } from "@/lib/dates";
import { loadRank } from "@/lib/rank";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { loadMonitoring } from "@/lib/monitor-data";
import { ago, LEVEL, type Level, type Snapshot } from "@/lib/monitor";
import { RankChip } from "@/components/trainer/rank-chip";
import { InviteCode } from "@/components/trainer/invite-code";
import { GuideCard } from "@/components/guide/guide-card";
import { InstallCard } from "@/components/pwa/install-app";
import { loadGuide } from "@/lib/guide-data";
import { LevelBadge } from "@/components/trainer/client-header";
import { byUrgency, FlagList, Timeline, TimelineLegend } from "@/components/monitor/flags";
import { Avatar, Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { Icon3D } from "@/components/brand";
import type { Profile } from "@/types/db";

export const metadata = { title: "ภาพรวมลูกค้า" };

const LEVELS: Level[] = ["red", "yellow", "green"];
const DOT: Record<Level, string> = { red: "bg-red", yellow: "bg-yellow", green: "bg-green" };

export default async function TrainerDashboard({ searchParams }: { searchParams: Promise<{ level?: string; q?: string; todo?: string }> }) {
  const { level: levelParam, q = "", todo } = await searchParams;
  const filter = LEVELS.includes(levelParam as Level) ? (levelParam as Level) : null;
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const today = todayISO();

  const { data: rels } = await supabase
    .from("coaching_relationships")
    .select("id, client_id, started_at, client:profiles!coaching_relationships_client_id_fkey(id, full_name)")
    .eq("trainer_id", trainer.id)
    .eq("status", "active")
    .order("started_at", { ascending: false });
  const clients = (rels ?? []).map((r) => ({ id: r.id, client_id: r.client_id, started_at: r.started_at, name: (one(r.client) as Pick<Profile, "full_name"> | null)?.full_name ?? "" }));
  const names = Object.fromEntries(clients.map((c) => [c.client_id, c.name]));

  const [{ snapshots, members, events }, balanceRes, { rank }, guide, asksRes] = await Promise.all([
    loadMonitoring(supabase, trainer.id, clients, today),
    supabase.rpc("my_balance").single(),
    loadRank(supabase, trainer.id),
    loadGuide("trainer"),
    supabase.from("coach_profile_requests").select("status, seen_at").in("kind", ["price", "online_price"]).order("created_at", { ascending: false }).limit(10),
  ]);
  // clients asking this trainer to plan their meals (README 6.43): first on the to-do, they wait on the answer
  const { data: planAsks } = await supabase.from("meal_planner_picks").select("id, client_id, client:profiles!meal_planner_picks_client_id_fkey(full_name)").eq("trainer_id", trainer.id).eq("status", "pending");
  const intakeWaiting = (await supabase.from("client_intakes").select("client_id", { count: "exact", head: true }).in("client_id", clients.map((c) => c.client_id)).in("status", ["submitted", "clearance"])).count ?? 0;
  const asks = (asksRes.data ?? []) as { status: string; seen_at: string | null }[];
  const askWaiting = asks.filter((a) => a.status === "pending").length;
  const askNews = asks.filter((a) => (a.status === "approved" || a.status === "rejected") && !a.seen_at).length;
  const balance = (balanceRes.data as { available: number } | null)?.available ?? 0;

  const snaps = clients.map((c) => snapshots.get(c.client_id)!).filter(Boolean);
  const count = (l: Level) => snaps.filter((s) => s.level === l).length;
  const adh = snaps.reduce((a, s) => ({ done: a.done + s.adherence.done, due: a.due + s.adherence.due }), { done: 0, due: 0 });
  const order: Record<Level, number> = { red: 0, yellow: 1, green: 2 };
  const shown = clients
    .filter((c) => !filter || snapshots.get(c.client_id)?.level === filter)
    .filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => order[snapshots.get(a.client_id)!.level] - order[snapshots.get(b.client_id)!.level]);
  const allFlags = snaps.flatMap((s) => s.flags).sort(byUrgency);
  const hidden = snaps.flatMap((s) => s.hidden);
  const mon = startOfWeek(today);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="ภาพรวมลูกค้า"
        description={`${formatThaiDate(today, "long")} · ดูแลอยู่ ${clients.length} คน`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <RankChip rank={rank} />
          </div>
        }
      />

      {/* งานวันนี้ first (README 6.43): what waits on the coach, most urgent on top, 4 at a glance */}
      {(allFlags.length > 0 || (planAsks ?? []).length > 0) && (
        <Panel>
          <PanelHeader title={`งานวันนี้ (${allFlags.length + (planAsks ?? []).length})`} action={<span className="text-xs text-muted">เรียงจากเรื่องด่วน</span>} />
          {(planAsks ?? []).length > 0 && (
            <ul className="divide-y divide-line border-b border-line">
              {(planAsks ?? []).map((a) => (
                <li key={a.id as string}>
                  <Link href={`/trainer/planner/${a.client_id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <span className="size-2 shrink-0 rounded-full bg-yellow" aria-hidden />
                    <span className="min-w-0 flex-1 text-[15px]"><b>{(one(a.client) as { full_name: string } | null)?.full_name.split(" ")[0]}</b> <span className="text-muted">ขอให้คุณวางแผนอาหารและอาหารเสริม</span></span>
                    <span className="shrink-0 text-sm font-medium text-brand-ink">ดูคำขอ</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <FlagList flags={todo === "all" ? allFlags.slice(0, 40) : allFlags.slice(0, 4)} hidden={hidden} names={names} />
          {allFlags.length > 4 && (
            <Link href={todo === "all" ? "/trainer" : "/trainer?todo=all"} className="block border-t border-line px-4 py-2.5 text-center text-sm font-medium text-brand-ink hover:bg-surface-2">
              {todo === "all" ? "ย่อรายการ" : `ดูทั้งหมด ${allFlags.length} รายการ`}
            </Link>
          )}
        </Panel>
      )}

      {/* looking after clients, one tap each; แบบประเมิน, โปรแกรม, อาหาร, อาหารเสริม ask whose first (README 6.43) */}
      <nav aria-label="ดูแลลูกค้า" className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] px-1.5 py-3 md:px-4">
        <h2 className="px-2.5 pb-1 text-[15px] font-bold md:px-0">ดูแลลูกค้า</h2>
        <ul className="grid grid-cols-3 gap-y-2 sm:grid-cols-6">
          {([
            ["/trainer/pick?for=intake", "แบบประเมิน", "results", intakeWaiting],
            ["/trainer/pick?for=program", "โปรแกรม", "workout", 0],
            ["/trainer/pick?for=meals", "แผนอาหาร", "meal", (planAsks ?? []).length],
            ["/trainer/pick?for=supps", "อาหารเสริม", "supplement", 0],
            ["/trainer/form-checks", "ตรวจฟอร์ม", "formcheck", 0],
            ["/trainer/chat", "แชท", "chat", 0],
          ] as const).map(([href, label, icon, badge]) => (
            <li key={href}>
              <Link href={href} className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-1.5 text-center hover:bg-surface-2">
                <span className="icon-tile relative grid size-14 place-items-center rounded-[18px]">
                  <Icon3D name={icon} size={40} />
                  {badge > 0 && <span className="num absolute -top-1 -right-1 min-w-5 rounded-full bg-red px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">{badge}</span>}
                </span>
                <span className="text-[13px] leading-tight font-medium">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* the two money doors: one wallet for every channel, and every price in one place (README 6.32) */}
      <nav aria-label="เงินและราคา" className="grid grid-cols-2 gap-3">
        <Link href="/trainer/earnings" className="flex flex-col items-start gap-2 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-3 hover:bg-surface-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="icon-tile grid size-14 shrink-0 place-items-center rounded-[18px]"><Icon3D name="wallet" size={42} /></span>
          <span className="min-w-0"><span className="block font-semibold">กระเป๋ารายได้</span><span className="num block text-sm text-muted">ถอนได้ {formatTHB(Number(balance))}</span></span>
        </Link>
        <Link href="/trainer/prices" className="relative flex flex-col items-start gap-2 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-3 hover:bg-surface-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="icon-tile relative grid size-14 shrink-0 place-items-center rounded-[18px]">
            <Icon3D name="price" size={42} />
            {askNews > 0 && <span className="num absolute -top-1 -right-1 min-w-5 rounded-full bg-red px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">{askNews}</span>}
          </span>
          <span className="min-w-0"><span className="block font-semibold">ปรับราคา</span><span className="block text-sm text-muted">{askWaiting ? `รอแอดมินอนุมัติ ${askWaiting}` : "ออนไลน์ · ที่ยิม · ค่าเดินทาง"}</span></span>
        </Link>
      </nav>

      {/* ทัวร์โค้ช (admin switch): the 6 getting-started missions */}
      <GuideCard state={guide} />
      <InstallCard />

      {clients.length === 0 ? (
        <>
          {trainer.invite_code && <InviteCode code={trainer.invite_code} siteUrl={siteUrl()} />}
          <EmptyState title="ยังไม่มีลูกค้า" body="ส่งลิงก์สมัครพร้อมรหัสเชิญให้ลูกค้า เมื่อสมัครเสร็จจะขึ้นที่นี่ทันที" />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {LEVELS.map((l) => (
              <Link
                key={l}
                href={filter === l ? "/trainer" : `/trainer?level=${l}`}
                aria-current={filter === l ? "true" : undefined}
                className={`rounded-[16px] border bg-surface px-4 py-3 hover:bg-surface-2 ${filter === l ? "border-brand ring-1 ring-brand" : "border-line"}`}
              >
                <p className="flex items-center gap-1.5 text-sm text-muted"><span className={`size-2 rounded-full ${DOT[l]}`} aria-hidden /> {LEVEL[l].label}</p>
                <p className="font-display text-2xl font-semibold"><span className="num">{count(l)}</span> <span className="text-sm font-normal text-muted">คน</span></p>
                <p className="text-xs text-muted">{LEVEL[l].hint}</p>
              </Link>
            ))}
            <div className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">
              <p className="text-sm text-muted">ฝึกตามแผน 14 วัน</p>
              <p className="num font-display text-2xl font-semibold">{adh.due ? `${Math.round((adh.done / adh.due) * 100)}%` : "-"}</p>
              <p className="text-xs text-muted">ทุกคนรวม {adh.done}/{adh.due} วันฝึก</p>
            </div>
          </div>

          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <h2 className="font-semibold">โปรแกรมของลูกค้าแต่ละคน{filter ? ` · ${LEVEL[filter].label}` : ""}</h2>
                <p className="text-xs text-muted">สัปดาห์นี้ {formatThaiDate(mon)} และสัปดาห์หน้า {formatThaiDate(addDays(mon, 7))} · แตะชื่อเพื่อดูและแก้แผน</p>
              </div>
              <form className="relative w-full sm:w-64" action="/trainer">
                {filter && <input type="hidden" name="level" value={filter} />}
                <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
                <input name="q" defaultValue={q} placeholder="ค้นหาชื่อลูกค้า" aria-label="ค้นหาชื่อลูกค้า" className="h-10 w-full rounded-md border border-line bg-surface pr-3 pl-9 text-[15px] focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
              </form>
            </div>
            <div className="border-b border-line px-4 py-2"><TimelineLegend /></div>
            {shown.length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ไม่พบลูกค้าที่ตรงเงื่อนไข</p>
            ) : (
              <ul className="divide-y divide-line">
                {shown.map((c) => (
                  <ClientRow key={c.client_id} name={c.name} snap={snapshots.get(c.client_id)!} daysLeft={members.get(c.client_id)!.daysLeft} hasSub={!!members.get(c.client_id)!.current} today={today} />
                ))}
              </ul>
            )}
          </Panel>

          <div className="grid grid-cols-1 gap-5">
            <Panel>
              <PanelHeader title="ความเคลื่อนไหวล่าสุด" action={<span className="text-xs text-muted">14 วัน</span>} />
              {events.length === 0 ? (
                <p className="p-4 text-[15px] text-muted">ยังไม่มีความเคลื่อนไหว</p>
              ) : (
                <ul className="divide-y divide-line">
                  {events.slice(0, 10).map((e, i) => (
                    <li key={`${e.clientId}-${e.at}-${i}`}>
                      <Link href={`/trainer/clients/${e.clientId}`} className="flex items-start gap-3 px-4 py-2.5 hover:bg-surface-2">
                        <Avatar name={names[e.clientId] ?? ""} size={32} />
                        <span className="min-w-0 flex-1 text-[15px]">
                          <span className="font-semibold">{names[e.clientId]?.split(" ")[0]}</span> {e.text}
                          {e.detail && <span className="block truncate text-sm text-muted">“{e.detail}”</span>}
                        </span>
                        <span className="shrink-0 text-xs text-muted">{formatDateTime(e.at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {trainer.invite_code && <InviteCode code={trainer.invite_code} siteUrl={siteUrl()} />}
        </>
      )}
    </div>
  );
}

function ClientRow({ name, snap: s, daysLeft, hasSub, today }: { name: string; snap: Snapshot; daysLeft: number; hasSub: boolean; today: string }) {
  const top = [...s.flags].sort(byUrgency).find((f) => f.tone !== "blue");
  const w = s.weight;
  return (
    <li>
      <Link href={`/trainer/clients/${s.clientId}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-surface-2 lg:grid-cols-[minmax(12rem,1.3fr)_minmax(10rem,1.2fr)_auto_6rem_7rem_auto]">
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={name} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-medium">{name || "ไม่มีชื่อ"}</span>
              {s.athlete && <Badge tone="blue">นักกีฬา</Badge>}
            </span>
            <span className="block truncate text-sm text-muted">{[s.goal, hasSub ? `เหลือ ${daysLeft} วัน` : "ไม่มีแพ็กเกจ"].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
        <span className="min-w-0 justify-self-end lg:justify-self-auto">
          <LevelBadge level={s.level} />
          <span className="mt-0.5 hidden truncate text-sm text-muted lg:block">{top ? top.text : `ล่าสุด ${ago(s.lastActive)}`}</span>
        </span>
        <span className="col-span-2 lg:col-span-1"><Timeline days={s.timeline} today={today} size="sm" /></span>
        <span className="hidden lg:block">
          <span className={`num block font-semibold ${s.adherence.pct != null && s.adherence.pct < 60 ? "text-red" : ""}`}>{s.adherence.pct == null ? "-" : `${s.adherence.pct}%`}</span>
          <span className="block text-xs text-muted">{s.adherence.done}/{s.adherence.due} วันฝึก</span>
        </span>
        <span className="hidden lg:block">
          {w ? (
            <>
              <span className="num block font-semibold">{w.latest} <span className="text-xs font-normal text-muted">kg</span></span>
              {w.delta != null && (
                <span className={`num inline-flex items-center text-xs ${w.onTrack === false ? "text-red" : "text-muted"}`}>
                  {w.delta > 0 ? <ArrowUpRight size={12} aria-hidden /> : <ArrowDownRight size={12} aria-hidden />}{w.delta > 0 ? "+" : ""}{w.delta} kg
                </span>
              )}
            </>
          ) : <span className="text-sm text-muted">-</span>}
        </span>
        <ChevronRight size={18} className="hidden text-muted lg:block" aria-hidden />
        {top && <span className="col-span-2 truncate text-sm text-muted lg:hidden">{top.text}</span>}
      </Link>
    </li>
  );
}
