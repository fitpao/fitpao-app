import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { freeStarts, leftText, packLabel, sessionsLeft, startsForPack } from "@/lib/onsite";
import { busyStarts, packsOf, sessionsOf, trainerSlots } from "@/lib/onsite-data";
import { confirmReturnedPacks } from "@/lib/payments/onsite-packs";
import { clientBook } from "@/actions/onsite";
import { SessionCard } from "@/components/onsite/session-card";
import { NextUp } from "@/components/onsite/next-up";
import { GymWeek } from "@/components/onsite/gym-week";
import { UpcomingRow } from "@/components/onsite/upcoming-row";
import { WeeklyBox } from "@/components/onsite/weekly-box";
import type { Pick } from "@/lib/standing";
import { CalendarPlus } from "lucide-react";
import { SlotPicker } from "@/components/onsite/slot-picker";
import { ReturnNotice } from "@/components/gyms/return-notice";
import { AdminNotice } from "@/components/admin/notice";
import { Notices } from "@/components/onsite/notices";
import { HealthNudge } from "@/components/onsite/health-check";
import { HEALTH_COLS, type HealthRow } from "@/lib/health-check";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { reviewsBy, trainersToReview } from "@/lib/review-data";
import { ReviewForm } from "@/components/reviews/review-form";
import { Stars } from "@/components/reviews/stars";
import { FitnessTable, type FitnessRow } from "@/components/onsite/fitness-table";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { addDays } from "@/lib/dates";
import { EXTEND_LATE_DAYS, extendError, refundError, refundUntil } from "@/lib/pack-requests";
import { refundAmount } from "@/lib/onsite";
import { PackRequests, type PackRequestView } from "@/components/onsite/pack-requests";
import { WaitingTransfers } from "@/components/pay/waiting-transfers";

export const metadata = { title: "เทรนที่ยิม" };

export default async function ClientOnsitePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; status?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const waiting = sp.status === "success" ? await confirmReturnedPacks(me.id) : false;
  const now = Date.now();
  const [packs, upcoming, recent, sw, toReview, myReviews] = await Promise.all([packsOf({ client: me.id }), sessionsOf({ client: me.id }, new Date(now - 3 * 3600_000).toISOString()), sessionsOf({ client: me.id }, undefined, 15), getSwitches(), trainersToReview(me.id), reviewsBy(me.id)]);
  const { data: healthData } = await (await createClient()).from("client_intakes").select(HEALTH_COLS).eq("client_id", me.id).maybeSingle();
  const healthRow = healthData as unknown as HealthRow | null;
  const { data: tests } = await createAdminClient().from("fitness_tests").select("id, day, rhr, sys, dia, pushup, plank, reach, step, posture, note").eq("client_id", me.id).order("day", { ascending: false }).limit(6);
  if (!sw.onsite && packs.length === 0) notFound();
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
  const live = packs.filter((k) => sessionsLeft(k, k.used) > 0 && (!k.expires_on || k.expires_on >= today));
  // ended lately with something left: the client may still ask for more time (illness, injury: README 6.35)
  const lapsed = packs.filter((k) => sessionsLeft(k, k.used) > 0 && !!k.expires_on && k.expires_on < today && k.expires_on >= addDays(today, -EXTEND_LATE_DAYS));
  const [cfg, reqRes] = await Promise.all([getPricing(), createAdminClient().from("pack_requests").select("id, pack_id, kind, status, days, granted_days, decision_note, created_at").eq("client_id", me.id).order("created_at", { ascending: false }).limit(50)]);
  const reqs = (reqRes.error ? [] : reqRes.data ?? []) as (PackRequestView & { pack_id: string })[];
  const allSessions = [...upcoming, ...recent];
  const requestsFor = (k: (typeof packs)[number]) => {
    const mine = reqs.filter((r) => r.pack_id === k.id);
    const taken = new Set(allSessions.filter((s) => s.pack_id === k.id && (s.status !== "booked" || Date.parse(s.starts_at) <= now) && ["booked", "done", "late_cancel", "no_show_client"].includes(s.status)).map((s) => s.id)).size;
    const until = refundUntil(k.paid_at, cfg.session.coolingOffDays);
    return {
      pending: mine.find((r) => r.status === "pending") ?? null,
      last: mine.find((r) => r.status !== "pending" && r.status !== "withdrawn") ?? null,
      extendable: !reqRes.error && !extendError(k, sessionsLeft(k, k.used), today),
      refund: !reqRes.error && until && !refundError(k, taken, now, cfg.session.coolingOffDays)
        ? { until: new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(until)), amount: formatTHB(refundAmount({ ...k, travel_fee_satang: k.travel_fee_satang ?? 0 }, k.sessions - k.refunded_sessions)) }
        : null,
    };
  };
  // open hours per trainer, minus the trainer's and my other sessions: for booking from a live pack, and for moving
  // a booked session (its pack may be fully booked)
  const booked = upcoming.filter((x) => x.status === "booked").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const pickPacks = packs.filter((k) => live.includes(k) || booked.some((x) => x.pack_id === k.id));
  const pickList = await Promise.all(pickPacks.map(async (k) => {
    const [slots, busy] = await Promise.all([trainerSlots(k.trainer_id), busyStarts({ trainer: k.trainer_id, client: me.id })]);
    return startsForPack(k, freeStarts(slots, k.gym_id, busy, now, 14, now), [...upcoming, ...recent]);
  }));
  const startsOf = new Map(pickPacks.map((k, i) => [k.id, pickList[i]]));
  const pickers = live.map((k) => startsOf.get(k.id) ?? []);
  // weekly bookings running (README 6.45; none before that SQL is run)
  const { data: ruleRows } = await createAdminClient().from("standing_bookings").select("id, pack_id, picks").eq("client_id", me.id).eq("active", true);
  const ruleOf = new Map(((ruleRows ?? []) as { id: string; pack_id: string; picks: Pick[] }[]).map((r) => [r.pack_id, r]));
  // sessions trained, for the week, the streak and badges (README 6.44)
  const { data: statRows } = await createAdminClient().from("onsite_sessions").select("starts_at, status, checked_in_at").eq("client_id", me.id).in("status", ["done", "booked", "no_show_client"]).lte("starts_at", new Date(now + 8 * 86_400_000).toISOString()).order("starts_at", { ascending: false }).limit(500);
  // everything already started that isn't the live session up top (done, canceled, absent, disputes)
  const past = recent.filter((s) => Date.parse(s.starts_at) < now && !(s.status === "booked" && s.checked_in_at)).filter((s) => s.status !== "booked" || Date.parse(s.starts_at) < now - 3 * 3600_000).slice(0, 10);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="นัดของฉัน" description="เทรนกับเทรนเนอร์ที่ยิม · นัด เลื่อน หรือยกเลิกฟรีก่อนนัด 12 ชั่วโมง · ถึงยิมแล้วสแกน QR ของเทรนเนอร์" />
      <ReturnNotice status={sp.status} waiting={waiting} />
      <WaitingTransfers userId={me.id} kinds={["session_pack"]} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <Notices userId={me.id} />
      {booked[0] ? (
        <NextUp s={booked[0]} now={now} starts={startsOf.get(booked[0].pack_id) ?? []} />
      ) : (
        <section className="flex flex-col items-center gap-1.5 rounded-[16px] border border-line bg-surface px-4 py-6 text-center">
          <CalendarPlus size={28} className="text-brand-ink" aria-hidden />
          <p className="font-semibold">ยังไม่มีนัดถัดไป</p>
          <p className="text-sm text-muted">{live.length ? "เลือกเวลาจากแพ็กด้านล่างได้เลย" : "ขอลิงก์แพ็กจากเทรนเนอร์ หรือหาเทรนเนอร์ใกล้คุณ"}</p>
        </section>
      )}
      <HealthNudge row={healthRow} hasSession={booked.length > 0 || packs.length > 0} />
      <GymWeek sessions={(statRows ?? []) as { starts_at: string; status: string; checked_in_at: string | null }[]} today={today} />
      {booked.length > 1 && (
        <Panel>
          <PanelHeader title={`นัดต่อจากนี้ (${booked.length - 1})`} />
          <ul className="divide-y divide-line">
            {booked.slice(1).map((x) => <UpcomingRow key={x.id} s={x} now={now} starts={startsOf.get(x.pack_id) ?? []} />)}
          </ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="แพ็กของฉัน" />
        {live.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ไม่มีแพ็กที่ใช้ได้ ขอลิงก์แพ็กจากเทรนเนอร์ของคุณ</p>
        ) : (
          <ul className="divide-y divide-line">
            {live.map((k, i) => (
              <li key={k.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                  <span className="font-semibold">{k.trainer?.full_name}</span>
                  <span className="num text-sm text-muted">{k.mode === "mobile" ? `นอกยิม · ${k.place_label ?? ""}` : k.gym?.name} · {k.kind === "monthly" ? `${packLabel(k)} · เทรนได้ทุกวัน วันละ 1 ครั้ง` : leftText(k, k.used)} · ใช้ได้ถึง {k.expires_on ? formatThaiDate(k.expires_on, "short") : "-"}</span>
                </p>
                {k.venue_fee_satang > 0 && <p className="text-xs text-muted">จ่ายค่าเข้ายิมแล้ว {formatTHB(k.venue_fee_satang)}/{k.kind === "monthly" ? "เดือน" : "ครั้ง"} แจ้งชื่อที่เคาน์เตอร์ว่ามาเทรนกับ {k.trainer?.full_name}</p>}
                <SlotPicker packId={k.id} starts={pickers[i]} action={clientBook} />
                <WeeklyBox packId={k.id} starts={pickers[i]} rule={ruleOf.get(k.id) ?? null} />
                <PackRequests packId={k.id} userId={me.id} {...requestsFor(k)} />
              </li>
            ))}
          </ul>
        )}
        {lapsed.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {lapsed.map((k) => (
              <li key={k.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="text-[15px]"><span className="font-semibold">{k.trainer?.full_name}</span> <span className="text-sm text-muted">· {packLabel(k)} หมดอายุ {formatThaiDate(k.expires_on!, "short")} · {leftText(k, k.used)}</span></p>
                <p className="text-xs text-muted">ป่วยหรือบาดเจ็บจนมาไม่ได้? ขอขยายเวลาได้ภายใน {EXTEND_LATE_DAYS} วันหลังหมดอายุ</p>
                <PackRequests packId={k.id} userId={me.id} {...requestsFor(k)} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {(tests ?? []).length > 0 && (
        <Panel id="fitness">
          <PanelHeader title="ผลทดสอบสมรรถภาพ" />
          <FitnessTable rows={(tests ?? []) as FitnessRow[]} />
          <p className="border-t border-line px-4 py-2 text-xs text-muted">ทดสอบโดยเทรนเนอร์ที่ยิม เกณฑ์เป็นตัวอย่างทั่วไปสำหรับผู้ใหญ่ ทดสอบซ้ำแล้วดีขึ้นได้ XP ในภารกิจ</p>
        </Panel>
      )}

      {toReview.length > 0 && (
        <Panel>
          <PanelHeader title="ให้คะแนนเทรนเนอร์" />
          <ul className="divide-y divide-line">
            {toReview.slice(0, 3).map((t) => (
              <li key={t.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="text-[15px]"><b className="font-semibold">{t.name}</b> <span className="text-sm text-muted">เทรนล่าสุด {formatThaiDate(t.last.slice(0, 10), "short")}</span></p>
                <ReviewForm trainerId={t.id} back="/client/onsite" compact />
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">รีวิวช่วยลูกค้าคนอื่นเลือกเทรนเนอร์ แสดงชื่อแบบย่อ แก้ทีหลังได้</p>
        </Panel>
      )}

      {past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">ที่ผ่านมา</h2>
          {past.map((s) => <SessionCard key={s.id} s={s} as="client" now={now} />)}
        </section>
      )}

      {myReviews.length > 0 && (
        <Panel id="reviews">
          <PanelHeader title="รีวิวของฉัน" />
          <ul className="divide-y divide-line">
            {myReviews.map((r) => (
              <li key={r.id} className="flex flex-col gap-1.5 px-4 py-3 text-[15px]">
                <p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{r.trainer}</b><Stars value={r.rating} /><span className="sr-only">{r.rating} ดาว</span></p>
                {r.body && <p className="break-words whitespace-pre-line">{r.body}</p>}
                {r.hidden_at && <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">ทีมงานซ่อนรีวิวนี้: {r.hide_reason}</p>}
                {r.reply && <p className="ml-3 border-l-2 border-line pl-3 text-sm"><span className="block text-xs text-muted">คำตอบจากเทรนเนอร์</span>{r.reply}</p>}
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-brand-ink">แก้รีวิว</summary>
                  <div className="mt-2"><ReviewForm trainerId={r.trainer_id} back="/client/onsite" initial={r} compact /></div>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
