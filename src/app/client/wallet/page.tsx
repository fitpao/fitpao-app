import Link from "next/link";
import { ChevronRight, QrCode } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership } from "@/lib/subscription";
import { getSwitches } from "@/lib/switches";
import { myGymOrders, type MyOrder } from "@/lib/gym-data";
import { packsOf } from "@/lib/onsite-data";
import { leftText, packLabel, sessionsLeft } from "@/lib/onsite";
import { EXTEND_LATE_DAYS } from "@/lib/pack-requests";
import { myCodes, promoUrl, today as promoToday, voucherLive } from "@/lib/promo-data";
import { addDays, formatThaiDate, toLocalISODate, todayISO } from "@/lib/dates";
import { Icon3D, type BrandIcon } from "@/components/brand";
import { PassCard, passState } from "@/components/gyms/pass-card";
import { WalletPass } from "@/components/client/wallet-pass";
import { VoucherLine } from "@/components/promo/cards";
import { Avatar, Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "กระเป๋าของฉัน" };

/** one line in the wallet: a picture, what it is, one line under it, and where it opens */
function Row({ href, icon, title, sub, badge }: { href: string; icon: React.ReactNode; title: React.ReactNode; sub: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
        <span className="grid size-11 shrink-0 place-items-center">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] font-semibold">{title}{badge}</span>
          <span className="num block text-sm text-muted">{sub}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  );
}

const tile = (name: BrandIcon) => <span className="icon-tile grid size-11 place-items-center rounded-[14px]"><Icon3D name={name} size={30} /></span>;

/** a group of gym passes, each with its QR (and an anchor for "เปิดบัตรเข้ายิม") */
function Passes({ id, title, orders, today, openId }: { id?: string; title: string; orders: MyOrder[]; today: string; openId?: string }) {
  if (!orders.length) return null;
  return (
    <section id={id} aria-label={title} className="flex scroll-mt-20 flex-col gap-2.5">
      <h2 className="fp-bar text-[18px] font-semibold">{title}</h2>
      <div className="grid gap-3 md:grid-cols-2 md:items-start">
        {orders.map((o) => <WalletPass key={o.id} order={o} gymName={o.gym?.name ?? "ยิม"} today={today} open={o.id === openId} />)}
      </div>
    </section>
  );
}

/**
 * กระเป๋าของฉัน (README 6.50): everything this client bought, in one place — gym memberships, gym entry passes and the
 * gym's PT (each with the QR for the counter), packs with trainers, the online coaching package, collected codes and
 * quest rewards. Used up or expired ones fold into ประวัติ. Paid things stay readable whatever the feature switches say.
 */
export default async function WalletPage() {
  const me = await requireRole("client");
  const supabase = await createClient();
  const today = todayISO();
  const [orders, packs, member, coach, codes, sw, rewardRes] = await Promise.all([
    myGymOrders(me.id),
    packsOf({ client: me.id }),
    getMembership(supabase, me.id),
    getMyCoach(me.id),
    myCodes(me.id),
    getSwitches(),
    createAdminClient().from("quest_claims").select("id, reward_label, reward_code, reward_status, reward_expires").eq("client_id", me.id).eq("reward_status", "ready").gte("reward_expires", today).order("reward_expires"),
  ]);

  const live = orders.filter((o) => passState(o, today).live);
  const oldPasses = orders.filter((o) => !passState(o, today).live);
  const members = live.filter((o) => o.kind === "member" || o.kind === "trainer");
  const entries = live.filter((o) => o.kind === "day");
  const pts = live.filter((o) => o.kind === "pt");
  // the pass to open at the counter today: a membership running now first, then today's entry pass
  const runsToday = (o: MyOrder) => !o.starts_on || o.starts_on <= today;
  const atDoor = members.find(runsToday) ?? entries.find(runsToday) ?? pts.find(runsToday) ?? null;

  const left = (k: (typeof packs)[number]) => sessionsLeft(k, k.used);
  const livePacks = packs.filter((k) => left(k) > 0 && (!k.expires_on || k.expires_on >= today));
  // expired a few days ago with sessions left: the client can still ask to extend (หน้านัด)
  const lapsed = packs.filter((k) => left(k) > 0 && !!k.expires_on && k.expires_on < today && k.expires_on >= addDays(today, -EXTEND_LATE_DAYS));
  const donePacks = packs.filter((k) => !livePacks.includes(k) && !lapsed.includes(k));

  const t = promoToday();
  const usableCodes = codes.filter((c) => !c.used_at && voucherLive(c.voucher, t) && c.partner?.active);
  const rewards = (rewardRes.error ? [] : rewardRes.data ?? []) as { id: string; reward_label: string | null; reward_code: string | null; reward_expires: string }[];

  const showOnline = !!(member.current || member.next || coach);
  const nothing = !orders.length && !packs.length && !member.current && !member.next && !usableCodes.length && !rewards.length;
  const liveCount = live.length + livePacks.length + (member.current ? 1 : 0) + (member.next ? 1 : 0) + usableCodes.length + rewards.length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader title="กระเป๋าของฉัน" description="ทุกอย่างที่คุณซื้อในฟิตเป้า: สมาชิกยิม บัตรเข้ายิม แพ็กเทรนกับเทรนเนอร์ แพ็กเกจออนไลน์ โค้ดส่วนลด และรางวัล" action={<Link href="/client/forms/request" className={buttonClass("secondary", "sm")}>ขอใบกำกับภาษี</Link>} />

      {!nothing && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-surface-2 px-3 py-1 font-medium">ใช้ได้ <b className="num">{liveCount}</b> รายการ</span>
          {members.length > 0 && <a href="#members" className="rounded-full border border-line bg-surface px-3 py-1">สมาชิกยิม {members.length}</a>}
          {entries.length > 0 && <a href="#entries" className="rounded-full border border-line bg-surface px-3 py-1">บัตรเข้ายิม {entries.length}</a>}
          {livePacks.length > 0 && <a href="#packs" className="rounded-full border border-line bg-surface px-3 py-1">แพ็กเทรน {livePacks.length}</a>}
          {member.current && <a href="#online" className="rounded-full border border-line bg-surface px-3 py-1">ออนไลน์</a>}
          {usableCodes.length > 0 && <a href="#codes" className="rounded-full border border-line bg-surface px-3 py-1">โค้ด {usableCodes.length}</a>}
        </div>
      )}

      {atDoor && (
        <a href={`#pass-${atDoor.id}`} className="btn-3d flex h-14 items-center justify-center gap-2 rounded-full px-5 text-[17px] font-semibold">
          <QrCode size={22} aria-hidden /> เปิดบัตรเข้ายิม · {atDoor.gym?.name ?? "ยิม"}
        </a>
      )}

      <Passes id="members" title="สมาชิกยิม" orders={members} today={today} openId={atDoor?.id} />
      <Passes id="entries" title="บัตรเข้ายิม" orders={entries} today={today} openId={atDoor?.id} />
      <Passes title="PT ของยิม" orders={pts} today={today} openId={atDoor?.id} />

      {(livePacks.length > 0 || lapsed.length > 0) && (
        <Panel id="packs">
          <PanelHeader title="แพ็กเทรนกับเทรนเนอร์" action={<Link href="/client/onsite" className="text-sm font-medium text-brand-ink">นัดของฉัน</Link>} />
          <ul className="divide-y divide-line">
            {livePacks.map((k) => (
              <Row key={k.id} href="/client/onsite" icon={<Avatar name={k.trainer?.full_name ?? "?"} size={40} />}
                title={k.trainer?.full_name ?? "เทรนเนอร์"} badge={<Badge tone="green">ใช้ได้</Badge>}
                sub={`${k.mode === "mobile" ? `นอกยิม · ${k.place_label ?? ""}` : k.gym?.name ?? ""} · ${k.kind === "monthly" ? packLabel(k) : leftText(k, k.used)}${k.expires_on ? ` · ถึง ${formatThaiDate(k.expires_on, "short")}` : ""}`} />
            ))}
            {lapsed.map((k) => (
              <Row key={k.id} href="/client/onsite" icon={<Avatar name={k.trainer?.full_name ?? "?"} size={40} />}
                title={k.trainer?.full_name ?? "เทรนเนอร์"} badge={<Badge tone="yellow">หมดอายุ · ขอขยายเวลาได้</Badge>}
                sub={`${packLabel(k)} · ${leftText(k, k.used)} · หมด ${formatThaiDate(k.expires_on!, "short")}`} />
            ))}
          </ul>
        </Panel>
      )}

      {showOnline && (
        <Panel id="online">
          <PanelHeader title="แพ็กเกจโค้ชออนไลน์" action={<Link href="/client/billing" className="text-sm font-medium text-brand-ink">{member.current ? "ต่ออายุ / ประวัติ" : "เลือกแพ็กเกจ"}</Link>} />
          <ul className="divide-y divide-line">
            {member.current ? (
              <Row href="/client/billing" icon={tile("package")} title={member.current.package.name}
                badge={<Badge tone={member.renewDue ? "yellow" : "green"}>{member.renewDue ? `เหลือ ${member.daysLeft} วัน` : "ใช้อยู่"}</Badge>}
                sub={`${coach ? `${coach.trainer.full_name} · ` : ""}ถึง ${formatThaiDate(toLocalISODate(member.current.current_period_end!), "short")}`} />
            ) : (
              <Row href="/client/billing" icon={tile("package")} title={member.expired ? "แพ็กเกจหมดแล้ว" : "ยังไม่มีแพ็กเกจที่ใช้อยู่"} sub={coach ? `เลือกแพ็กเกจเพื่อเริ่มกับ ${coach.trainer.full_name}` : "เลือกแพ็กเกจ"} />
            )}
            {member.next && (
              <Row href="/client/billing" icon={tile("package")} title={member.next.package.name} badge={<Badge tone="blue">ต่ออายุแล้ว</Badge>}
                sub={`เริ่ม ${formatThaiDate(toLocalISODate(member.next.current_period_start!), "short")} ถึง ${formatThaiDate(toLocalISODate(member.next.current_period_end!), "short")}`} />
            )}
          </ul>
        </Panel>
      )}

      {usableCodes.length > 0 && (
        <Panel id="codes">
          <PanelHeader title="โค้ดส่วนลด" action={sw.ads ? <Link href="/client/deals" className="text-sm font-medium text-brand-ink">ดีลทั้งหมด</Link> : undefined} />
          <ul className="divide-y divide-line">
            {usableCodes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <VoucherLine v={c.voucher} partner={{ name: c.partner!.name, color: c.partner!.color, logo: promoUrl(c.partner!.logo_path) }} />
                {c.voucher.use_at === "partner"
                  ? <span className="rounded-md border border-dashed border-line px-3 py-1.5 font-mono text-[15px] font-semibold tracking-wider">{c.voucher.code}</span>
                  : <Badge tone="green">ใช้ให้อัตโนมัติตอนชำระ</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {rewards.length > 0 && (
        <Panel>
          <PanelHeader title="รางวัลจากภารกิจ" />
          <ul className="divide-y divide-line">
            {rewards.map((r) => (
              <Row key={r.id} href="/client/quests?tab=rewards" icon={tile("promo")} title={r.reward_label ?? "รางวัล"}
                sub={`${r.reward_code ? `รหัส ${r.reward_code} · ` : ""}ใช้ได้ถึง ${formatThaiDate(r.reward_expires, "short")}`} />
            ))}
          </ul>
        </Panel>
      )}

      {nothing && (
        <EmptyState title="กระเป๋ายังว่าง" body="ซื้อบัตรเข้ายิม สมาชิกยิม แพ็กเทรนกับเทรนเนอร์ หรือแพ็กเกจออนไลน์ แล้วจะเก็บไว้ที่นี่ เปิดให้พนักงานสแกนที่เคาน์เตอร์ได้เลย"
          action={sw.gyms ? <Link href="/client/gyms" className="btn-3d inline-flex h-11 items-center rounded-full px-5 font-semibold">ดูยิมพาร์ทเนอร์</Link> : undefined} />
      )}

      {(oldPasses.length > 0 || donePacks.length > 0) && (
        <details className="rounded-[14px] border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">ประวัติ: ใช้ครบ หมดอายุ หรือคืนเงินแล้ว ({oldPasses.length + donePacks.length})</summary>
          <div className="flex flex-col gap-3 border-t border-line p-3">
            {oldPasses.map((o) => <PassCard key={o.id} order={o} gymName={o.gym?.name ?? "ยิม"} today={today} />)}
            {donePacks.length > 0 && (
              <ul className="divide-y divide-line rounded-[14px] border border-line opacity-80">
                {donePacks.map((k) => (
                  <Row key={k.id} href="/client/onsite" icon={<Avatar name={k.trainer?.full_name ?? "?"} size={40} />} title={k.trainer?.full_name ?? "เทรนเนอร์"}
                    badge={<Badge>{left(k) > 0 ? "หมดอายุ" : "ใช้ครบแล้ว"}</Badge>}
                    sub={`${packLabel(k)} · ${k.mode === "mobile" ? "นอกยิม" : k.gym?.name ?? ""}${k.paid_at ? ` · ซื้อ ${formatThaiDate(toLocalISODate(k.paid_at), "short")}` : ""}`} />
                ))}
              </ul>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
