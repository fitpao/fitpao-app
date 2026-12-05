import Link from "next/link";
import { GuideReopen } from "@/components/guide/guide-reopen";
import { InstallRow } from "@/components/pwa/install-app";
import { BellRing, Activity, CalendarClock, Crown, Search, FileText, HeartPulse, MapPinned, MessageCircle, Pill, Scale, ScanLine, ScrollText, ShieldCheck, Store, Ticket, Video } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, todayISO, toLocalISODate } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { athleteAlerts, type BpLog, type LabResult, type Sex } from "@/lib/athlete";
import { athleteEnabled, getSwitches } from "@/lib/switches";
import { myGyms } from "@/lib/gym-data";
import { ownedProviders } from "@/lib/wellness-data";
import { GOALS, type Goal } from "@/lib/intake";
import { MenuSection, SignOutRow, type MenuItem } from "@/components/account/menu";
import { Icon3D, Mark } from "@/components/brand";
import { ProfileForm } from "@/components/account/profile-form";
import { Avatar } from "@/components/ui/misc";
import { AvatarPicker } from "@/components/account/avatar-picker";
import { avatarSrc } from "@/lib/avatar";

export const metadata = { title: "บัญชี" };

const INTAKE_HINT = { draft: "ยังไม่ส่ง", submitted: "รอโค้ชตรวจ", clearance: "รอใบรับรองแพทย์", approved: "เรียบร้อย" } as const;

export default async function ClientAccountPage() {
  const me = await requireRole("client");
  const supabase = await createClient();
  const today = todayISO();
  const [claims, coach, member, intakeRes, bodyRes, reportsRes, asksRes, labsRes, bpsRes] = await Promise.all([
    supabase.auth.getClaims(),
    getMyCoach(me.id),
    getMembership(supabase, me.id),
    supabase.from("client_intakes").select("status, goal, sex").eq("client_id", me.id).maybeSingle(),
    supabase.from("body_logs").select("weight_kg, log_date").eq("client_id", me.id).order("log_date", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("progress_reports").select("id", { count: "exact", head: true }).eq("client_id", me.id).is("read_at", null),
    supabase.from("med_notes").select("id", { count: "exact", head: true }).eq("client_id", me.id).eq("ask", true).is("resolved_at", null),
    supabase.from("lab_results").select("*").eq("client_id", me.id).order("test_date"),
    supabase.from("bp_logs").select("measured_at, sys, dia").eq("client_id", me.id).order("measured_at", { ascending: false }).limit(30),
  ]);
  const email = (claims.data?.claims?.email as string | undefined) ?? "";
  const intake = intakeRes.data as { status: keyof typeof INTAKE_HINT; goal: string | null; sex: Sex | null } | null;
  const body = bodyRes.data as { weight_kg: number; log_date: string } | null;
  // athlete section (lib/features.ts): hidden entirely while the switch is off
  const athlete = (await athleteEnabled()) && (member.current?.package.tier === "athlete" || (labsRes.data ?? []).length > 0);
  const alerts = athlete ? athleteAlerts((labsRes.data ?? []) as LabResult[], (bpsRes.data ?? []) as BpLog[], intake?.sex ?? "male", today) : [];
  const reds = alerts.filter((a) => a.tone === "red").length;
  const asks = asksRes.count ?? 0;

  const health: MenuItem[] = [
    ...(athlete
      ? [{ href: "/client/athlete", label: "สุขภาพนักกีฬา", icon: Activity, badge: asks ? { text: `โค้ชถาม ${asks}`, tone: "yellow" as const } : reds ? { text: `${reds} แจ้งเตือน`, tone: "red" as const } : alerts.length ? { text: `${alerts.length} ควรติดตาม`, tone: "yellow" as const } : null }]
      : []),
    { href: "/client/body", label: "ร่างกายและผล BIA", icon: Scale, hint: body ? `${Number(body.weight_kg)} kg` : undefined },
    { href: "/client/intake", label: "ประวัติสุขภาพและ PAR-Q+", icon: HeartPulse, hint: intake ? INTAKE_HINT[intake.status] : "ยังไม่กรอก" },
    { href: "/client/supplements", label: "อาหารเสริม", icon: Pill },
    { href: "/client/reports", label: "สรุปความคืบหน้ารายเดือน", icon: FileText, badge: reportsRes.count ? { text: "ใหม่", tone: "blue" } : null },
    { href: "/client/form-check", label: "ตรวจฟอร์ม", icon: Video },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="page-band band-dark">
        <div>
          <div className="flex items-center gap-3.5">
            <AvatarPicker userId={me.id} name={me.full_name} src={avatarSrc(me.avatar_url)} size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[24px] leading-tight font-bold md:text-[28px]">{me.full_name || "ผู้ใช้"}</h1>
              <p className="truncate text-sm text-white/80">{email}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/client/billing" className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-sm hover:bg-white/20">
              <Crown size={14} className="text-yellow" aria-hidden /> {member.current ? member.current.package.name : member.expired ? "แพ็กเกจหมดแล้ว" : "ยังไม่มีแพ็กเกจ"}
            </Link>
            {coach && (
              <Link href="/client/chat" className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-sm hover:bg-white/20">
                <MessageCircle size={14} className="text-[#c7f36b]" aria-hidden /> {/^โค้ช/.test(coach.trainer.full_name) ? coach.trainer.full_name : `โค้ช ${coach.trainer.full_name}`}
              </Link>
            )}
          </div>
          <details className="mt-3 border-t border-white/15 pt-3">
            <summary className="cursor-pointer text-sm font-medium text-[#c7f36b]">แก้ไขโปรไฟล์</summary>
            <div className="mt-3 rounded-[16px] bg-surface p-4 text-ink"><ProfileForm name={me.full_name} phone={me.phone} /></div>
          </details>
        </div>
      </section>

      <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        <Link href="/client/billing" className="hero flex min-w-44 snap-start flex-col justify-between gap-6 rounded-[16px] p-4">
          <span className="grid size-10 place-items-center rounded-full bg-white/15"><Crown size={20} className="text-[#f5b82e]" aria-hidden /></span>
          <span>
            <span className="block font-semibold">{member.current?.package.name ?? "เลือกแพ็กเกจ"}</span>
            <span className="block text-sm text-white/85">{member.current && member.until ? `ใช้ได้ถึง ${formatThaiDate(toLocalISODate(member.until), "short")} · เหลือ ${member.daysLeft} วัน` : "เริ่มเทรนกับโค้ช"}</span>
          </span>
        </Link>
        <Link href="/client/body" className="flex min-w-44 snap-start flex-col justify-between gap-6 rounded-[16px] border border-line bg-surface p-4 hover:bg-surface-2">
          <Icon3D name="body" size={44} />
          <span>
            <span className="block font-semibold">ร่างกาย</span>
            <span className="block text-sm text-muted">{body ? `${Number(body.weight_kg)} kg · ${formatThaiDate(body.log_date)}` : "ยังไม่ได้บันทึก"}</span>
          </span>
        </Link>
        <Link href="/client/intake" className="flex min-w-44 snap-start flex-col justify-between gap-6 rounded-[16px] border border-line bg-surface p-4 hover:bg-surface-2">
          <span className="icon-tile grid size-11 place-items-center rounded-2xl"><Mark size={28} /></span>
          <span>
            <span className="block font-semibold">เป้าหมายของฉัน</span>
            <span className="block text-sm text-muted">{intake?.goal ? GOALS[intake.goal as Goal]?.label : "ยังไม่ได้ตั้ง"}</span>
          </span>
        </Link>
      </div>

      <MenuSection title="สุขภาพของฉัน" items={health} />
      <MenuSection
        title="ทั่วไป"
        items={[
          // everything bought, whatever is switched on (README 6.50)
          { href: "/client/wallet", label: "กระเป๋าของฉัน: บัตรยิม สมาชิก แพ็กเทรน", icon: Ticket },
          { href: "/client/billing", label: "แพ็กเกจและการชำระเงิน", icon: Crown, badge: member.renewDue || member.expired ? { text: member.expired ? "หมดแล้ว" : `เหลือ ${member.daysLeft} วัน`, tone: "yellow" } : null },
          ...((await getSwitches()).find && (await getSwitches()).onsite ? [{ href: "/client/find", label: "หาเทรนเนอร์", icon: Search }] : []),
          ...((await getSwitches()).onsite ? [{ href: "/client/onsite", label: "เทรนที่ยิม: แพ็กและนัดของฉัน", icon: CalendarClock }] : []),
          ...((await getSwitches()).gyms ? [{ href: "/client/gyms", label: "ยิมพาร์ทเนอร์", icon: MapPinned }] : []),
          ...((await myGyms(me.id)).length ? [{ href: "/gym", label: "หน้ายิมของฉัน (เคาน์เตอร์)", icon: ScanLine }] : []),
          ...((await ownedProviders(me.id)).length ? [{ href: "/provider", label: "หน้าร้าน Wellness ของฉัน", icon: Store }] : []),
        ]}
      />
      <MenuSection
        title="ความเป็นส่วนตัวและเอกสาร"
        items={[
          { href: "/client/notify", label: "การแจ้งเตือน (มือถือ · LINE)", icon: BellRing },
          { href: "/client/account/privacy", label: "ข้อมูลส่วนตัว ความยินยอม และลบบัญชี", icon: ShieldCheck },
          { href: "/legal", label: "ข้อกำหนดและนโยบาย", icon: ScrollText },
        ]}
      />
      <MenuSection title="ความช่วยเหลือ" items={[{ href: "/client/chat", label: "แชทกับโค้ช", icon: MessageCircle }]} />
      <InstallRow />
      <GuideReopen role="client" />
      <SignOutRow />
    </div>
  );
}
