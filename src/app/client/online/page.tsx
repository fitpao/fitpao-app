import Link from "next/link";
import { Check, ChevronRight, Circle, Dumbbell, MessageCircle, Moon, Pill, UtensilsCrossed, Video, Weight } from "lucide-react";
import { Icon3D, type BrandIcon } from "@/components/brand";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { byoConnected } from "@/lib/coach-access";
import { addDays, formatThaiDate, formatTime, isISODate, todayISO } from "@/lib/dates";
import { getMembership, neverPaid, paidNow } from "@/lib/subscription";
import { loadOnlineDay, loadWeekTrain } from "@/lib/online-day-data";
import type { DayKind, OnlineDay } from "@/lib/online-day";
import { MEAL_SLOT_LABEL } from "@/lib/constants";
import { TIMING } from "@/lib/supps";
import { DateStrip } from "@/components/date-strip";
import { WeekTrain } from "@/components/client/week-train";
import { BuyFirst } from "@/components/client/buy-first";
import { SuppChecklist } from "@/components/supps/supp-checklist";
import { Avatar, Badge, EmptyState, Panel, PanelHeader, TargetBar, PageHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import type { MealSlot } from "@/types/db";

export const metadata = { title: "เทรนออนไลน์" };

const KIND: Record<DayKind, { Icon: typeof Check; tone: string }> = {
  train: { Icon: Dumbbell, tone: "bg-brand-soft text-brand-ink" },
  meal: { Icon: UtensilsCrossed, tone: "bg-[#fff1ea] text-[#c2410c]" },
  supp: { Icon: Pill, tone: "bg-green-soft text-green" },
  body: { Icon: Weight, tone: "bg-surface-2 text-ink" },
  form: { Icon: Video, tone: "bg-yellow-soft text-ink" },
  chat: { Icon: MessageCircle, tone: "bg-brand-soft text-brand-ink" },
};
const CHECK_ICON: Record<"train" | "meals" | "supps", BrandIcon> = { train: "workout", meals: "meal", supps: "supplement" };
const Tick = () => <span className="grid size-6 shrink-0 place-items-center rounded-full bg-green text-on-accent"><Check size={14} strokeWidth={3} aria-hidden /></span>;

/**
 * เทรนออนไลน์ (README 6.40): what the home's เทรนออนไลน์ card opens once the client has a package — the day at a
 * glance (training, meals against the plan, supplements) and a timeline of what's done. No ads here (ads: the home
 * banner and the find lists only). ?date= picks another day of the week strip.
 */
export default async function ClientOnlinePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const me = await requireRole("client");
  const { date: q } = await searchParams;
  const today = todayISO();
  const date = isISODate(q) && q <= addDays(today, 31) ? q : today;
  const supabase = await createClient();
  const [coach, member] = await Promise.all([getMyCoach(me.id), getMembership(supabase, me.id)]);
  const first = coach?.trainer.full_name.split(" ")[0] || "โค้ช";
  if (!coach) return <EmptyState title="ยังไม่มีโค้ชออนไลน์" body="ใส่รหัสเชิญจากโค้ชที่หน้าแรก" action={<Link href="/client" className={buttonClass("secondary", "sm")}>ไปหน้าแรก</Link>} />;
  const byo = await byoConnected(supabase, me.id); // the coach's own client, connected (README 6.68)
  if (neverPaid(member) && !byo)
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="เทรนออนไลน์" />
        <BuyFirst coach={coach.trainer.full_name} what="โปรแกรมฝึกและแผนอาหาร" />
      </div>
    );
  const [{ day: x, checklist, marks }, unread, weekTrain] = await Promise.all([
    loadOnlineDay(supabase, me.id, date, coach.id),
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("relationship_id", coach.id).neq("sender_id", me.id).is("read_at", null),
    loadWeekTrain(supabase, me.id, today),
  ]);
  const isToday = date === today;
  const canTick = date <= today && date >= addDays(today, -7);
  const pct = x.total ? Math.round((x.done / x.total) * 100) : 0;
  const nUnread = unread.count ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="page-band flex items-center gap-3">
        <Avatar name={coach.trainer.full_name} size={50} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[26px] leading-tight font-bold md:text-[32px]">เทรนออนไลน์</h1>
          <p className="truncate text-sm text-muted">กับ{first}{paidNow(member) ? ` · แพ็กเกจเหลือ ${member.daysLeft} วัน` : byo ? " · เชื่อมแอปกับโค้ชแล้ว" : " · แพ็กเกจหมดแล้ว"}</p>
        </div>
        <Link href="/client/chat" className="relative inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[15px] font-semibold text-navy hover:bg-surface-2" aria-label={`แชท${first}${nUnread ? ` มีข้อความใหม่ ${nUnread}` : ""}`}>
          <MessageCircle size={18} aria-hidden /> แชท
          {nUnread > 0 && <span className="num absolute -top-1 -right-1 min-w-5 rounded-full bg-red px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">{nUnread}</span>}
        </Link>
      </header>
      <DateStrip selected={date} today={today} basePath="/client/online" marks={marks} />

      <Summary x={x} isToday={isToday} pct={pct} />
      <WeekTrain days={weekTrain} today={today} />

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <TrainPanel x={x} date={date} today={today} />
          <MealsPanel x={x} date={date} today={today} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Timeline x={x} isToday={isToday} />
          {checklist.length > 0 && (
            <Panel>
              <PanelHeader title={isToday ? "อาหารเสริมวันนี้" : "อาหารเสริม"} />
              {canTick ? <SuppChecklist key={date} items={checklist} date={date} /> : (
                <ul className="divide-y divide-line">
                  {x.supps.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                      {s.taken_at ? <Tick /> : <Circle size={24} className="shrink-0 text-line" aria-hidden />}
                      <span className="min-w-0 flex-1"><span className="block font-medium">{s.name}</span><span className="block text-sm text-muted">{s.dose}</span></span>
                      <span className="shrink-0 text-sm text-muted">{TIMING[s.timing]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
          <Panel>
            <PanelHeader title="ส่งให้โค้ชดู" />
            <ul className="divide-y divide-line">
              {([
                ["/client/form-check", "ส่งคลิปตรวจฟอร์ม", x.forms ? `ส่งแล้ว ${x.forms} คลิป` : "ถ่ายท่าที่ไม่แน่ใจ โค้ชตอบพร้อมจุดที่ต้องแก้", "formcheck"],
                ["/client/body", "บันทึกน้ำหนัก", x.weight != null ? `${isToday ? "วันนี้" : "วันนั้น"} ${x.weight} kg` : "ชั่งตอนเช้าหลังตื่นนอน", "body"],
                ["/client/reports", "สรุปรายเดือน", "ดูความคืบหน้าที่โค้ชสรุปให้", "chart"],
              ] as const).map(([href, t, sub, icon]) => (
                <li key={href}>
                  <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <Icon3D name={icon} size={36} />
                    <span className="min-w-0 flex-1"><span className="block font-semibold">{t}</span><span className="block truncate text-sm text-muted">{sub}</span></span>
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Summary({ x, isToday, pct }: { x: OnlineDay; isToday: boolean; pct: number }) {
  const rest = x.workout?.is_rest_day;
  return (
    <section aria-label="สรุปวันนี้" className="hero rounded-[20px] p-4 md:p-5">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-white/85">{isToday ? "วันนี้ทำแล้ว" : `${formatThaiDate(x.date, "long")} ทำแล้ว`}</p>
          {x.total ? (
            <p className="num text-[34px] leading-tight font-bold">{x.done}<span className="text-xl font-semibold text-white/80"> / {x.total}</span></p>
          ) : (
            <p className="text-[26px] leading-tight font-bold">{rest ? "วันพัก" : "ไม่มีแผนวันนี้"}</p>
          )}
        </div>
        {x.total > 0 && <p className="num pb-1.5 text-sm font-semibold">{x.done === x.total ? "ครบแล้ว เก่งมาก" : `${pct}%`}</p>}
      </div>
      {x.total > 0 && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-valuemin={0} aria-valuemax={x.total} aria-valuenow={x.done} aria-label="ทำไปแล้ว">
          <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
        </div>
      )}
      {x.checks.length > 0 ? (
        <ul className={`mt-3 grid gap-2 ${x.checks.length === 3 ? "grid-cols-3" : x.checks.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
          {x.checks.map((c) => {
            const ok = c.done === c.total;
            return (
              <li key={c.key} className="flex min-w-0 flex-col items-center gap-1 rounded-[16px] bg-white/95 px-2 pt-2.5 pb-2 text-center text-ink sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left">
                <span className="relative shrink-0">
                  <Icon3D name={CHECK_ICON[c.key]} size={34} />
                  {ok && <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-green text-on-accent ring-2 ring-white"><Check size={12} strokeWidth={3} aria-hidden /></span>}
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold sm:text-sm">{c.label}<span className="num hidden sm:inline"> {c.total > 1 ? `${c.done}/${c.total}` : ""}</span></span>
                  <span className={`num block text-[13px] font-bold sm:hidden ${ok ? "text-green" : ""}`}>{c.total > 1 ? `${c.done}/${c.total}` : ok ? "เสร็จแล้ว" : "ยังไม่ฝึก"}</span>
                  <span className="hidden truncate text-xs text-muted sm:block">{c.line}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-[15px] text-white/90">{rest ? x.workout?.notes || "พักผ่อนให้เต็มที่ ดื่มน้ำ นอนให้พอ" : "โค้ชยังไม่ได้ใส่โปรแกรมหรือแผนอาหารของวันนี้"}</p>
      )}
    </section>
  );
}

function TrainPanel({ x, date, today }: { x: OnlineDay; date: string; today: string }) {
  const w = x.workout;
  const badge = !w ? null : w.is_rest_day ? <Badge>วันพัก</Badge> : w.checkin ? <Badge tone="green"><Check size={13} aria-hidden /> เสร็จแล้ว</Badge> : x.sets.done ? <Badge tone="blue"><span className="num">{x.sets.done}/{x.sets.total} เซ็ต</span></Badge> : <Badge tone="yellow">ยังไม่เริ่ม</Badge>;
  return (
    <Panel>
      <PanelHeader title={<span className="flex items-center gap-2"><Dumbbell size={18} className="text-brand-ink" aria-hidden /> ฝึก{w && !w.is_rest_day ? ` · ${w.title}` : ""}</span>} action={badge} />
      {!w ? (
        <p className="px-4 py-4 text-[15px] text-muted">ไม่มีโปรแกรมฝึกในวันนี้</p>
      ) : w.is_rest_day ? (
        <p className="flex items-start gap-2.5 px-4 py-4 text-[15px]"><Moon size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />{w.notes || "วันพัก เดินเบา ๆ หรือยืดเหยียดได้"}</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {w.exercises.map((e) => {
              const ok = e.logged >= e.sets;
              return (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  {ok ? <Tick /> : <Circle size={24} className="shrink-0 text-line" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${ok ? "text-muted" : ""}`}>{e.name}</span>
                    <span className="num block text-sm text-muted">{e.sets} × {e.reps}{e.weight_kg ? ` · ${Number(e.weight_kg)} kg` : ""}</span>
                  </span>
                  <span className="num shrink-0 text-sm font-semibold">{Math.min(e.logged, e.sets)}/{e.sets}<span className="sr-only"> เซ็ต</span></span>
                </li>
              );
            })}
          </ul>
          {w.checkin?.client_note && <p className="border-t border-line px-4 py-2.5 text-sm text-muted">บันทึกถึงโค้ช: {w.checkin.client_note}</p>}
          {date <= today && (
            <div className="border-t border-line p-3">
              <Link href={`/client/workouts?date=${date}`} className={buttonClass(w.checkin ? "secondary" : date === today ? "key" : "primary", "md", "w-full")}>
                {w.checkin ? "ดูผลการฝึก" : x.sets.done ? "บันทึกเซ็ตต่อ" : date === today ? "เริ่มฝึก" : "บันทึกย้อนหลัง"} <ChevronRight size={16} aria-hidden />
              </Link>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function MealsPanel({ x, date, today }: { x: OnlineDay; date: string; today: string }) {
  const sent = x.meals.filter((m) => m.logs.length).length;
  const t = x.target;
  return (
    <Panel>
      <PanelHeader title={<span className="flex items-center gap-2"><UtensilsCrossed size={18} className="text-[#c2410c]" aria-hidden /> กิน</span>}
        action={x.meals.length ? <Badge tone={sent === x.meals.length ? "green" : sent ? "blue" : "yellow"}><span className="num">ส่งรูปแล้ว {sent}/{x.meals.length}</span></Badge> : undefined} />
      {t && (t.kcal || t.p) ? (
        <div className="grid gap-2.5 border-b border-line px-4 py-3.5 sm:grid-cols-2 sm:gap-x-5">
          <TargetBar label="พลังงาน" value={x.eaten.kcal} target={t.kcal} unit="kcal" />
          <TargetBar label="โปรตีน" value={x.eaten.p} target={t.p} unit="g" />
          <TargetBar label="คาร์บ" value={x.eaten.c} target={t.c} unit="g" />
          <TargetBar label="ไขมัน" value={x.eaten.f} target={t.f} unit="g" />
          <p className="text-xs text-muted sm:col-span-2">นับจากมื้อในแผนที่ส่งรูปแล้ว</p>
        </div>
      ) : null}
      {x.meals.length === 0 ? (
        <p className="px-4 py-4 text-[15px] text-muted">{t ? "ไม่มีเมนูในวันนี้" : "ยังไม่มีแผนอาหาร"} ส่งรูปที่กินให้โค้ชดูได้</p>
      ) : (
        <ul className="divide-y divide-line">
          {x.meals.map(({ meal, logs }) => {
            const fb = logs.find((l) => l.trainer_feedback)?.trainer_feedback;
            return (
              <li key={meal.id} className="flex items-start gap-3 px-4 py-2.5">
                {logs.length ? <Tick /> : <Circle size={24} className="mt-0.5 shrink-0 text-line" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-muted">{MEAL_SLOT_LABEL[meal.slot as MealSlot]}</span>
                  <span className="block font-medium">{meal.name}</span>
                  {logs.length > 0 && <span className="block text-sm text-green">ส่งรูปแล้ว {formatTime(logs[0].created_at)}</span>}
                  {fb && <span className="mt-1 block rounded-[10px] bg-brand-soft px-2.5 py-1.5 text-sm">โค้ช: {fb}</span>}
                </span>
                {meal.calories != null && <span className="num shrink-0 text-sm text-muted">{meal.calories} kcal</span>}
              </li>
            );
          })}
        </ul>
      )}
      {x.offPlan.length > 0 && <p className="border-t border-line px-4 py-2.5 text-sm text-muted">มื้อนอกแผน {x.offPlan.length} รูป{x.offPlan.some((l) => l.trainer_feedback) ? " · โค้ชตอบแล้ว" : ""}</p>}
      {date <= today && (
        <div className="border-t border-line p-3">
          <Link href={`/client/meals?date=${date}`} className={buttonClass(sent === x.meals.length && x.meals.length ? "secondary" : "primary", "md", "w-full")}>ส่งรูปอาหาร <ChevronRight size={16} aria-hidden /></Link>
        </div>
      )}
    </Panel>
  );
}

function Timeline({ x, isToday }: { x: OnlineDay; isToday: boolean }) {
  return (
    <Panel>
      <PanelHeader title={isToday ? "วันนี้ทำอะไรไปแล้ว" : "วันนั้นทำอะไรไปแล้ว"} action={x.events.length ? <span className="num text-sm text-muted">{x.events.length} รายการ</span> : undefined} />
      {x.events.length === 0 ? (
        <p className="px-4 py-4 text-[15px] text-muted">{isToday ? "ยังไม่มีบันทึกวันนี้ เริ่มจากส่งรูปมื้อแรกหรือบันทึกเซ็ตแรก" : "ไม่มีบันทึกในวันนั้น"}</p>
      ) : (
        <ol className="flex flex-col px-4 py-3" aria-label="ไทม์ไลน์">
          {x.events.map((e, i) => {
            const k = KIND[e.kind];
            return (
              <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                {i < x.events.length - 1 && <span className="absolute top-9 bottom-0 left-[51px] w-px bg-line" aria-hidden />}
                <span className="num w-9 shrink-0 pt-1.5 text-right text-[13px] text-muted">{e.time || "—"}</span>
                <span className={`grid size-8 shrink-0 place-items-center rounded-full ${k.tone}`}><k.Icon size={16} aria-hidden /></span>
                <span className="min-w-0 flex-1 pt-1">
                  <span className="block text-[15px] leading-snug font-medium">{e.title}</span>
                  {e.sub && <span className="block text-sm text-muted">{e.sub}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
