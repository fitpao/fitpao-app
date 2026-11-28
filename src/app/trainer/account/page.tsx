import { BellRing, CalendarClock, ClipboardCheck, MapPinned, Medal, MessageCircle, ScanLine, ScrollText, ShieldCheck, Store, Users, Wallet, Wrench } from "lucide-react";
import { getSwitches } from "@/lib/switches";
import { myGyms } from "@/lib/gym-data";
import { ownedProviders } from "@/lib/wellness-data";
import { GuideReopen } from "@/components/guide/guide-reopen";
import { InstallRow } from "@/components/pwa/install-app";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { formatTHB } from "@/lib/format";
import { loadRank, RANKS } from "@/lib/rank";
import { MenuSection, SignOutRow } from "@/components/account/menu";
import { ProfileForm } from "@/components/account/profile-form";
import { InviteCode } from "@/components/trainer/invite-code";
import { Avatar } from "@/components/ui/misc";
import { AvatarPicker } from "@/components/account/avatar-picker";
import { avatarSrc } from "@/lib/avatar";

export const metadata = { title: "บัญชี" };

export default async function TrainerAccountPage() {
  const me = await requireRole("trainer");
  const supabase = await createClient();
  const [claims, balanceRes, { rank }, pending] = await Promise.all([
    supabase.auth.getClaims(),
    supabase.rpc("my_balance").single(),
    loadRank(supabase, me.id),
    supabase.from("form_checks").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const email = (claims.data?.claims?.email as string | undefined) ?? "";
  const balance = Number((balanceRes.data as { available: number } | null)?.available ?? 0);

  return (
    <div className="flex flex-col gap-6">
      <section className="page-band">
        <div className="flex items-center gap-3.5">
          <AvatarPicker userId={me.id} name={me.full_name} src={avatarSrc(me.avatar_url)} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[24px] leading-tight font-bold md:text-[28px]">{me.full_name || "โค้ช"}</h1>
            <p className="truncate text-sm text-white/80">{email}</p>
          </div>
          <span className="rounded-full px-3 py-1 text-sm font-semibold" style={{ background: RANKS[rank].soft, color: RANKS[rank].color }}>{RANKS[rank].label}</span>
        </div>
        <details className="mt-3 border-t border-white/15 pt-3">
          <summary className="cursor-pointer text-sm font-medium text-white underline decoration-lime decoration-2 underline-offset-4">แก้ไขโปรไฟล์</summary>
          <div className="mt-3 rounded-[16px] bg-surface p-4 text-ink"><ProfileForm name={me.full_name} phone={me.phone} nameLocked={!!me.approved_at} /></div>
        </details>
      </section>

      {me.invite_code && <InviteCode code={me.invite_code} siteUrl={siteUrl()} />}

      <MenuSection
        title="งานโค้ช"
        items={[
          { href: "/trainer", label: "ภาพรวมลูกค้า", icon: Users },
          { href: "/trainer/form-checks", label: "ตรวจฟอร์ม", icon: ClipboardCheck, badge: pending.count ? { text: `รอตรวจ ${pending.count}`, tone: "yellow" } : null },
          { href: "/trainer/chat", label: "แชท", icon: MessageCircle },
          { href: "/trainer/tools", label: "เครื่องมือ: โปรไฟล์การ์ด นามบัตร แบบฟอร์ม", icon: Wrench },
          ...((await getSwitches()).onsite ? [{ href: "/trainer/onsite", label: "เทรนที่ยิม: นัด ขายแพ็ก ยืนยันตัวตน", icon: CalendarClock }] : []),
          ...((await getSwitches()).gyms ? [{ href: "/trainer/gyms", label: "ยิมและบัตรเทรนเนอร์", icon: MapPinned }] : []),
          ...((await myGyms(me.id)).length ? [{ href: "/gym", label: "หน้ายิมของฉัน (เคาน์เตอร์)", icon: ScanLine }] : []),
          ...((await ownedProviders(me.id)).length ? [{ href: "/provider", label: "หน้าร้าน Wellness ของฉัน", icon: Store }] : []),
        ]}
      />
      <MenuSection
        title="รายได้และระดับ"
        items={[
          { href: "/trainer/earnings", label: "รายได้และถอนเงิน", icon: Wallet, hint: `ถอนได้ ${formatTHB(balance)}` },
          { href: "/trainer/rank", label: "ระดับโค้ชและสิทธิประโยชน์", icon: Medal, hint: RANKS[rank].label },
        ]}
      />
      <MenuSection
        title="ความเป็นส่วนตัวและเอกสาร"
        items={[
          { href: "/trainer/notify", label: "การแจ้งเตือนนัด (มือถือ · LINE)", icon: BellRing },
          { href: "/trainer/account/privacy", label: "ข้อมูลส่วนตัว ความยินยอม และลบบัญชี", icon: ShieldCheck },
          { href: "/legal/trainer", label: "สัญญาเทรนเนอร์", icon: ScrollText },
          { href: "/legal", label: "ข้อกำหนดและนโยบายทั้งหมด", icon: ScrollText },
        ]}
      />
      <InstallRow />
      <GuideReopen role="trainer" />
      <SignOutRow />
    </div>
  );
}
