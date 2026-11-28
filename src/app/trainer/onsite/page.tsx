import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { freeStarts, leftText, packLabel, sessionsLeft, startsForPack } from "@/lib/onsite";
import { busyStarts, onsiteProfile, packsOf, readiness, sessionsOf, trainerSlots } from "@/lib/onsite-data";
import { healthForTrainer, type HealthInfo } from "@/lib/health-check-data";
import { trainerBook } from "@/actions/onsite";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { SessionCard } from "@/components/onsite/session-card";
import { SlotPicker } from "@/components/onsite/slot-picker";
import { AdminNotice } from "@/components/admin/notice";
import { Notices } from "@/components/onsite/notices";
import { PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { Icon3D } from "@/components/brand";

export const metadata = { title: "เทรนที่ยิม" };

export default async function TrainerOnsitePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const sp = await searchParams;
  const now = Date.now();
  const [p, slots, packs, upcoming, recent, busy] = await Promise.all([
    onsiteProfile(me.id), trainerSlots(me.id), packsOf({ trainer: me.id }),
    sessionsOf({ trainer: me.id }, new Date(now - 3 * 3600_000).toISOString()), sessionsOf({ trainer: me.id }, undefined, 15), busyStarts({ trainer: me.id }),
  ]);
  const { steps, ready } = readiness(p, slots);
  const live = packs.filter((k) => sessionsLeft(k, k.used) > 0 && (!k.expires_on || k.expires_on >= new Date(now + 7 * 3600_000).toISOString().slice(0, 10)));
  const past = recent.filter((s) => Date.parse(s.starts_at) < now - 3 * 3600_000).slice(0, 10);
  // the health check before each coming session (only clients with a paid pack with this trainer)
  const health = await healthForTrainer(me.id, upcoming.filter((s) => s.status === "booked").map((s) => s.client_id));
  const healthOf = (id: string): HealthInfo => health.get(id) ?? { row: null, state: { done: false, checkedAt: null, ageDays: null, expired: false, asked: false, clearance: false, canTrain: false, blocker: "ลูกค้ายังไม่ได้ทำแบบประเมินสุขภาพ (PAR-Q+) ในแอป" }, summary: null, log: [] };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เทรนที่ยิม" description="นัดลูกค้าที่ซื้อแพ็กผ่านแอป เช็คอินด้วย QR แทนเซ็นชื่อ เงินถอนได้ตามวันรอของระดับโค้ช ไม่ต้องรอเทรนครบ" />
      <OnsiteTabs here="/trainer/onsite" />
      {/* money is one wallet with online coaching; prices are all in one place (README 6.32) */}
      <nav aria-label="เงินและราคา" className="flex flex-wrap gap-2">
        <Link href="/trainer/earnings?ch=gym#in" className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-sm font-semibold hover:bg-surface-2"><Icon3D name="wallet" size={28} /> กระเป๋ารายได้ (รวมออนไลน์)</Link>
        <Link href="/trainer/prices#onsite" className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-sm font-semibold hover:bg-surface-2"><Icon3D name="price" size={28} /> ปรับราคา</Link>
      </nav>
      <AdminNotice ok={sp.ok} error={sp.error} />
      <Notices userId={me.id} />
      {!ready && (
        <Panel>
          <PanelHeader title="ก่อนเริ่มรับลูกค้าที่ยิม" />
          <ul className="divide-y divide-line">
            {steps.map((s) => (
              <li key={s.key}><Link href={s.href} className="flex items-center gap-3 px-4 py-3 text-[15px] hover:bg-surface-2">{s.done ? <CheckCircle2 size={20} className="text-green" aria-hidden /> : <Circle size={20} className="text-muted" aria-hidden />}<span className={s.done ? "text-muted line-through" : "font-medium"}>{s.label}</span></Link></li>
            ))}
          </ul>
        </Panel>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">นัดที่กำลังจะถึง</h2>
        {upcoming.length === 0 ? <p className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 text-[15px] text-muted">ยังไม่มีนัด</p> : upcoming.map((s) => <SessionCard key={s.id} s={s} as="trainer" now={now} health={s.status === "booked" ? healthOf(s.client_id) : undefined} />)}
      </section>

      <Panel>
        <PanelHeader title="ลูกค้าที่มีแพ็ก" action={<Link href="/trainer/onsite/sell" className="text-sm font-medium text-brand-ink">ขายแพ็กใหม่</Link>} />
        {live.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มี ส่งลิงก์แพ็กให้ลูกค้าที่หน้า ขายแพ็ก</p>
        ) : (
          <ul className="divide-y divide-line">
            {live.map((k) => (
              <li key={k.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                  <Link href={`/trainer/onsite/clients/${k.client_id}`} className="font-semibold hover:underline">{k.client?.full_name || "ลูกค้า"}</Link>
                  <Link href={`/trainer/onsite/clients/${k.client_id}`} className="text-sm font-medium text-brand-ink">สุขภาพและแผนอาหาร</Link>
                  <Link href={`/trainer/onsite/assess/${k.client_id}`} className="text-sm font-medium text-brand-ink">ทดสอบสมรรถภาพ</Link>
                  <span className="num text-sm text-muted">{k.mode === "mobile" ? `นอกยิม · ${k.place_label ?? ""}` : k.gym?.name} · {k.kind === "monthly" ? packLabel(k) : leftText(k, k.used)} · ถึง {k.expires_on ? formatThaiDate(k.expires_on, "short") : "-"} · {formatTHB(k.price_satang)}</span>
                </p>
                {k.mode === "mobile" && k.place_address && <p className="text-sm text-muted">ที่อยู่: {k.place_address}</p>}
                <SlotPicker packId={k.id} starts={startsForPack(k, freeStarts(slots, k.gym_id, busy, now, 14, now), [...upcoming, ...recent])} action={trainerBook} cta="นัดให้ลูกค้า" />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">ที่ผ่านมา</h2>
          {past.map((s) => <SessionCard key={s.id} s={s} as="trainer" now={now} />)}
        </section>
      )}
    </div>
  );
}
