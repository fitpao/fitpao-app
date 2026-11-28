import Link from "next/link";
import { Activity, Banknote, ChevronRight, CircleUserRound, Dumbbell, Layers, ShieldCheck, Target, TrendingUp, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime, formatThaiDate, toLocalISODate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { monthKeys, monthLabel } from "@/lib/admin-stats";
import { monthMoney } from "@/lib/money-report";
import { loadMoneyRows } from "@/lib/money-data";
import { adminNav } from "@/lib/admin-nav";
import { AdminMenu } from "@/components/admin/admin-menu";
import { one } from "@/lib/one";
import { athleteEnabled } from "@/lib/switches";
import { RevenueChart } from "@/components/admin/revenue-chart";
import { PayBadge } from "@/components/admin/pay-badge";
import { Avatar, Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "ภาพรวมระบบ" };

type Overview = Record<
  "trainers" | "trainers_pending" | "clients" | "suspended" | "new_7d" | "no_trainer" | "active_subs" | "athlete_subs" | "expiring_14d" | "payouts_processing" | "payouts_processing_satang" | "form_checks_pending" | "pending_payments_24h" | "data_requests_open" | "data_requests_due_7d" | "breaches_open",
  number
>;
const ROLE = { trainer: "เทรนเนอร์", client: "ลูกค้า", admin: "ผู้ดูแล" } as const;

function Tile({ label, value, sub, href, tone, icon: Icon }: { label: string; value: string; sub?: string; href?: string; tone?: "yellow" | "red"; icon?: LucideIcon }) {
  const body = (
    <span className="flex items-start gap-3">
      {Icon && <span className="hidden size-10 shrink-0 place-items-center rounded-[12px] bg-brand-soft text-brand-ink sm:grid"><Icon size={22} aria-hidden /></span>}
      <span className="min-w-0">
        <span className="block text-sm text-muted">{label}</span>
        <span className="num block font-display text-[24px] leading-tight font-bold md:text-[26px]">{value}</span>
        {sub && <span className={`mt-0.5 block text-xs ${tone === "red" ? "text-red" : tone === "yellow" ? "text-ink/80" : "text-muted"}`}>{sub}</span>}
      </span>
    </span>
  );
  const cls = `rounded-[18px] border bg-surface px-4 py-3.5 shadow-[var(--shadow-card)] ${tone === "yellow" ? "border-yellow" : tone === "red" ? "border-red" : "border-line"}`;
  return href ? <Link href={href} className={`${cls} hover:bg-surface-2`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export default async function AdminOverview() {
  const { db } = await requireAdmin();
  const today = todayISO();
  const months = monthKeys(today, 6);
  const athleteOn = await athleteEnabled();
  const [ov, moneyRows, recentPay, signups, payouts, nav, priceAsksRes] = await Promise.all([
    db.rpc("admin_overview"),
    loadMoneyRows(),
    db.from("payments").select("id, amount_satang, status, created_at, paid_at, client:profiles!payments_client_id_fkey(id, full_name)").order("created_at", { ascending: false }).limit(8),
    db.from("profiles").select("id, full_name, role, created_at, approved_at, suspended_at").neq("role", "admin").order("created_at", { ascending: false }).limit(8),
    db.from("payouts").select("id, amount_satang, requested_at, trainer:profiles!payouts_trainer_id_fkey(id, full_name), gym:gyms(id, name)").eq("status", "processing").order("requested_at").limit(5),
    adminNav(db),
    // trainers asking for a higher price wait for the admin (README 6.30–6.31)
    db.from("coach_profile_requests").select("kind, trainer:profiles!coach_profile_requests_trainer_id_fkey!inner(approved_at)").eq("status", "pending").in("kind", ["price", "online_price"]).not("trainer.approved_at", "is", null),
  ]);
  const priceAsks = (priceAsksRes.data ?? []) as { kind: string }[];
  // what happened this month across the app (counts only)
  const from = `${today.slice(0, 7)}-01T00:00:00+07:00`;
  const c = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const [done, missed, entries, visits, claims, reviews, adsLive] = await Promise.all([
    c(db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("status", "done").gte("starts_at", from)),
    c(db.from("onsite_sessions").select("id", { count: "exact", head: true }).in("status", ["no_show_client", "no_show_trainer"]).gte("starts_at", from)),
    c(db.from("gym_checkins").select("id", { count: "exact", head: true }).gte("created_at", from)),
    c(db.from("gym_visits").select("id", { count: "exact", head: true }).neq("status", "void").gte("at", from)),
    c(db.from("quest_claims").select("id", { count: "exact", head: true }).gte("created_at", from)),
    c(db.from("trainer_reviews").select("id", { count: "exact", head: true }).gte("created_at", from)),
    c(db.from("ads").select("id", { count: "exact", head: true }).eq("status", "active").lte("starts_on", today).gte("ends_on", today)),
  ]);
  const o = (ov.data ?? {}) as Overview;
  // every channel: online coaching, trainers at the gym, gyms, ads (lib/money-report.ts)
  const mm = months.map((k) => monthMoney(moneyRows, k));
  const rev = mm.map((x) => ({ month: x.month, gross: x.clientsPaid, fee: x.platform.total, coach: x.toTrainers + x.toGyms, count: x.counts.online + x.counts.packs + x.counts.gymOrders }));
  const cur = rev.at(-1)!;
  const prev = rev.at(-2)!;
  const growth = prev.gross ? Math.round(((cur.gross - prev.gross) / prev.gross) * 100) : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ภาพรวมระบบ" description={formatThaiDate(today, "long")} />
      {priceAsks.length > 0 && (
        <Link href="/admin/profile-requests" role="status" className="flex items-center gap-3 rounded-[16px] border border-yellow bg-yellow-soft px-4 py-3 text-[15px] hover:brightness-[0.98]">
          <TrendingUp size={20} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <b>เทรนเนอร์ขอปรับราคา {priceAsks.length} รายการ</b> รอตรวจหลักฐานและอนุมัติ
            <span className="block text-sm text-ink/75">เทรนออนไลน์ {priceAsks.filter((a) => a.kind === "online_price").length} · เทรนที่ยิม {priceAsks.filter((a) => a.kind === "price").length} · ราคาที่อนุมัติต้องไม่ต่ำกว่าราคากลาง</span>
          </span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      )}
      <AdminMenu items={nav} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={Wallet} label="ลูกค้าจ่ายเดือนนี้" value={formatTHB(cur.gross)} sub={growth == null ? `${cur.count} รายการ` : `${growth >= 0 ? "+" : ""}${growth}% จากเดือนก่อน`} href="/admin/revenue" />
        <Tile icon={Target} label="ฟิตเป้าได้เดือนนี้" value={formatTHB(cur.fee)} sub={`เทรนเนอร์และยิมได้ ${formatTHB(cur.coach)}`} href="/admin/revenue" />
        <Tile icon={Layers} label="ลูกค้าที่มีแพ็กเกจ" value={`${o.active_subs ?? 0}`} sub={`${athleteOn ? `นักกีฬา ${o.athlete_subs ?? 0} · ` : ""}หมดใน 14 วัน ${o.expiring_14d ?? 0}`} href="/admin/users?role=client" />
        <Tile
          icon={Banknote}
          label="รอโอนให้เทรนเนอร์"
          value={formatTHB(o.payouts_processing_satang ?? 0)}
          sub={`${o.payouts_processing ?? 0} คำขอ`}
          href="/admin/payouts"
          tone={(o.payouts_processing ?? 0) > 0 ? "yellow" : undefined}
        />
        <Tile
          icon={Dumbbell}
          label="เทรนเนอร์"
          value={`${o.trainers ?? 0}`}
          sub={(o.trainers_pending ?? 0) > 0 ? `รออนุมัติ ${o.trainers_pending} คน` : undefined}
          href={(o.trainers_pending ?? 0) > 0 ? "/admin/users?status=pending" : "/admin/users?role=trainer"}
          tone={(o.trainers_pending ?? 0) > 0 ? "yellow" : undefined}
        />
        <Tile icon={Users} label="ลูกค้า" value={`${o.clients ?? 0}`} sub={`ยังไม่มีเทรนเนอร์ ${o.no_trainer ?? 0}`} href="/admin/users?role=client&status=no_trainer" tone={(o.no_trainer ?? 0) > 0 ? "yellow" : undefined} />
        <Tile icon={UserPlus} label="สมัครใหม่ 7 วัน" value={`${o.new_7d ?? 0}`} href="/admin/users" />
        <Tile icon={CircleUserRound} label="บัญชีที่ถูกระงับ" value={`${o.suspended ?? 0}`} sub={`คลิปรอโค้ชตรวจ ${o.form_checks_pending ?? 0}`} href="/admin/users?status=suspended" />
        <Tile
          icon={ShieldCheck}
          label="คำขอ PDPA ที่รอ"
          value={`${o.data_requests_open ?? 0}`}
          sub={(o.breaches_open ?? 0) > 0 ? `เหตุข้อมูลรั่วไหลเปิดอยู่ ${o.breaches_open}` : (o.data_requests_due_7d ?? 0) > 0 ? `ครบกำหนดใน 7 วัน ${o.data_requests_due_7d}` : "ตอบภายใน 30 วัน"}
          href="/admin/pdpa"
          tone={(o.breaches_open ?? 0) > 0 ? "red" : (o.data_requests_due_7d ?? 0) > 0 ? "yellow" : undefined}
        />
        <Tile icon={Activity} label="หมวดนักกีฬา" value={athleteOn ? "เปิดอยู่" : "ปิดอยู่"} sub="เปิดหรือปิดที่สวิตช์ฟีเจอร์" href="/admin/settings" />
      </div>

      <Panel>
        <PanelHeader title="กิจกรรมเดือนนี้" action={<Link href="/admin/trainers" className="text-sm font-medium text-brand-ink">เทรนเนอร์และยิม</Link>} />
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-4 lg:grid-cols-7">
          {([["เทรนที่ยิมเสร็จ", done, "/admin/onsite"], ["ไม่มาตามนัด", missed, "/admin/onsite"], ["สแกนเข้ายิม", entries, "/admin/gyms"], ["เช็คอินภารกิจ", visits, "/admin/quests"], ["ภารกิจสำเร็จ", claims, "/admin/quests"], ["รีวิวใหม่", reviews, "/admin/reviews"], ["โฆษณาที่แสดงอยู่", adsLive, "/admin/promo?tab=ads"]] as const).map(([l, v, h]) => (
            <Link key={l} href={h} className="rounded-md hover:bg-surface-2"><span className="block text-xs text-muted">{l}</span><span className="num block text-xl font-semibold">{v.toLocaleString("th-TH")}</span></Link>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        <Panel>
          <PanelHeader title="รายรับ 6 เดือน (ทุกช่องทาง)" action={<Link href="/admin/revenue" className="text-sm font-medium text-brand-ink">รายงานรายได้</Link>} />
          <div className="p-4"><RevenueChart label="ลูกค้าจ่าย" data={rev} tip={(d) => `${monthLabel(d.month)} · ลูกค้าจ่าย ${formatTHB(d.gross)} · ฟิตเป้าได้ ${formatTHB(d.fee)} · เทรนเนอร์และยิมได้ ${formatTHB(d.coach)}`} /></div>
          <div className="relative overflow-x-auto border-t border-line">
            <table className="w-full min-w-[28rem] text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-normal">เดือน</th><th className="px-2 py-2 text-right font-normal">ลูกค้าจ่าย</th><th className="px-2 py-2 text-right font-normal">ฟิตเป้าได้</th><th className="px-4 py-2 text-right font-normal">เทรนเนอร์และยิมได้</th></tr></thead>
              <tbody className="divide-y divide-line">
                {[...rev].reverse().map((r) => (
                  <tr key={r.month}>
                    <td className="px-4 py-2">{monthLabel(r.month)}</td>
                    <td className="num px-2 py-2 text-right">{formatTHB(r.gross)}</td>
                    <td className="num px-2 py-2 text-right">{formatTHB(r.fee)}</td>
                    <td className="num px-4 py-2 text-right">{formatTHB(r.coach)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title="คำขอถอนเงินรอโอน" action={<Link href="/admin/payouts" className="text-sm font-medium text-brand-ink">ทั้งหมด</Link>} />
            {(payouts.data ?? []).length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ไม่มีคำขอค้าง</p>
            ) : (
              <ul className="divide-y divide-line">
                {(payouts.data ?? []).map((p) => {
                  const t = one(p.trainer) as { id: string; full_name: string } | null;
                  const g = one(p.gym) as { id: string; name: string } | null;
                  return (
                    <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                      <span className="min-w-0 flex-1 truncate">{t?.full_name ?? (g ? `ยิม ${g.name}` : "")}</span>
                      <span className="num font-medium">{formatTHB(p.amount_satang)}</span>
                      <span className="text-xs text-muted">{formatDateTime(p.requested_at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel>
            <PanelHeader title="สมัครล่าสุด" action={<Link href="/admin/users" className="text-sm font-medium text-brand-ink">ผู้ใช้ทั้งหมด</Link>} />
            <ul className="divide-y divide-line">
              {(signups.data ?? []).map((u) => (
                <li key={u.id}>
                  <Link href={`/admin/users/${u.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <Avatar name={u.full_name} size={32} />
                    <span className="min-w-0 flex-1 truncate text-[15px]">{u.full_name || "ไม่มีชื่อ"}</span>
                    {u.role === "trainer" && !u.approved_at && !u.suspended_at ? <Badge tone="yellow">รออนุมัติ</Badge> : <Badge tone={u.role === "trainer" ? "blue" : "neutral"}>{ROLE[u.role as keyof typeof ROLE]}</Badge>}
                    <span className="text-xs text-muted">{formatThaiDate(toLocalISODate(u.created_at))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Panel>
        <PanelHeader title="การชำระเงินล่าสุด" action={<Link href="/admin/payments" className="inline-flex items-center text-sm font-medium text-brand-ink">ทั้งหมด <ChevronRight size={16} aria-hidden /></Link>} />
        <ul className="divide-y divide-line">
          {(recentPay.data ?? []).map((p) => {
            const c = one(p.client) as { id: string; full_name: string } | null;
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                <span className="w-32 shrink-0 text-sm text-muted">{formatDateTime(p.created_at)}</span>
                {c ? <Link href={`/admin/users/${c.id}`} className="min-w-0 flex-1 truncate hover:underline">{c.full_name}</Link> : <span className="flex-1" />}
                <span className="num font-medium">{formatTHB(p.amount_satang)}</span>
                <PayBadge status={p.status} />
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
