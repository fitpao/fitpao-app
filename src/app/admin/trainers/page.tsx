import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { monthLabel } from "@/lib/admin-stats";
import { monthMoney } from "@/lib/money-report";
import { loadMoneyRows, namesOf } from "@/lib/money-data";
import { loadRank, RANKS } from "@/lib/rank";
import { reviewStatsFor } from "@/lib/review-data";
import { REVIEW_MIN_AVG } from "@/lib/reviews";
import { RatingLine } from "@/components/reviews/stars";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "เทรนเนอร์และยิม" };

function Tile({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const body = <><p className="text-sm text-muted">{label}</p><p className="num font-display text-2xl font-semibold">{value}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</>;
  return href ? <Link href={href} className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3 hover:bg-surface-2">{body}</Link> : <div className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">{body}</div>;
}

/** how trainers and gyms are doing: who sells, who needs a look, what is waiting */
export default async function AdminTrainersPage() {
  const { db } = await requireAdmin();
  const month = todayISO().slice(0, 7);
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const n = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const [rows, approved, pending, verified, listed, partnerGyms, pausedRes, idChecks, disputes, payouts, adReview, flagged, missedRes, reviewRows, profileReqs] = await Promise.all([
    loadMoneyRows(),
    n(db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "trainer").not("approved_at", "is", null).is("suspended_at", null)),
    n(db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "trainer").is("approved_at", null).is("suspended_at", null)),
    n(db.from("onsite_profiles").select("trainer_id", { count: "exact", head: true }).eq("id_status", "verified")),
    n(db.from("onsite_profiles").select("trainer_id", { count: "exact", head: true }).eq("id_status", "verified").eq("listed", true)),
    n(db.from("gyms").select("id", { count: "exact", head: true }).eq("status", "active").eq("partner", true)),
    db.from("gyms").select("id, name").eq("status", "active").eq("partner", true).eq("paused", true),
    n(db.from("onsite_profiles").select("trainer_id", { count: "exact", head: true }).eq("id_status", "pending")),
    n(db.from("onsite_sessions").select("id", { count: "exact", head: true }).not("disputed_at", "is", null).is("resolved_at", null)),
    n(db.from("payouts").select("id", { count: "exact", head: true }).eq("status", "processing")),
    n(db.from("ads").select("id", { count: "exact", head: true }).eq("status", "review")),
    n(db.from("gym_visits").select("id", { count: "exact", head: true }).eq("status", "flagged")),
    // trainers who missed sessions or cancelled late in the last 30 days
    db.from("onsite_sessions").select("trainer_id, status, trainer_late").gte("starts_at", since30).or("status.eq.no_show_trainer,trainer_late.eq.true").limit(5000),
    db.from("trainer_reviews").select("trainer_id").is("hidden_at", null).limit(20000),
    n(db.from("coach_profile_requests").select("id, trainer:profiles!coach_profile_requests_trainer_id_fkey!inner(approved_at)", { count: "exact", head: true }).eq("status", "pending").not("trainer.approved_at", "is", null)),
  ]);
  const m = monthMoney(rows, month);
  const topT = m.trainers.slice(0, 10);
  const topG = m.gyms.slice(0, 10);
  // reliability: 2+ misses or late cancels in 30 days
  const missed = new Map<string, number>();
  (missedRes.data ?? []).forEach((s) => missed.set(s.trainer_id as string, (missed.get(s.trainer_id as string) ?? 0) + 1));
  const unreliable = [...missed.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]);
  // low stars: average under 3 with enough reviews to mean something
  const reviewed = [...new Set((reviewRows.data ?? []).map((r) => r.trainer_id as string))];
  const stats = await reviewStatsFor([...new Set([...reviewed, ...topT.map((t) => t.trainerId)])]);
  const lowStars = reviewed.filter((id) => { const s = stats.get(id); return s && s.count >= REVIEW_MIN_AVG && s.avg < 3; });
  const names = await namesOf([...new Set([...topT.map((t) => t.trainerId), ...unreliable.map(([id]) => id), ...lowStars])], topG.map((g) => g.gymId));
  const ranks = await Promise.all(topT.map((t) => loadRank(db, t.trainerId).then((r) => r.rank).catch(() => null)));

  const todo = [
    { n: pending, label: "เทรนเนอร์รออนุมัติ", href: "/admin/users?status=pending" },
    { n: profileReqs, label: "คำขอจากเทรนเนอร์ (โปรไฟล์ บัญชี ราคา)", href: "/admin/profile-requests" },
    { n: idChecks, label: "รอตรวจบัตร (เทรนที่ยิม)", href: "/admin/onsite" },
    { n: disputes, label: "ข้อโต้แย้งเรื่องไม่มา", href: "/admin/onsite" },
    { n: payouts, label: "คำขอถอนเงินรอโอน", href: "/admin/payouts" },
    { n: adReview, label: "โฆษณารอตรวจ", href: "/admin/promo?tab=ads" },
    { n: flagged, label: "เช็คอินที่ถูกพักไว้", href: "/admin/quests" },
  ].filter((x) => x.n > 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เทรนเนอร์และยิม" description={`ใครขายได้ ใครต้องดูแล และงานที่รออยู่ · ยอดขาย ${monthLabel(month)}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label="เทรนเนอร์ที่อนุมัติแล้ว" value={`${approved}`} sub={pending ? `รออนุมัติ ${pending}` : undefined} href="/admin/users?role=trainer" />
        <Tile label="ยืนยันตัวตนเทรนที่ยิม" value={`${verified}`} sub={`แสดงในหน้าหาเทรนเนอร์ ${listed}`} href="/admin/onsite" />
        <Tile label="ยิมพาร์ทเนอร์ที่ขายในแอป" value={`${partnerGyms}`} sub={(pausedRes.data ?? []).length ? `ปิดขายชั่วคราว ${(pausedRes.data ?? []).length}` : undefined} href="/admin/gyms" />
        <Tile label="เทรนเนอร์ที่มียอดเดือนนี้" value={`${m.trainers.length}`} sub={`ได้รวม ${formatTHB(m.toTrainers)}`} href="/admin/revenue?tab=trainers" />
        <Tile label="ยิมที่มียอดเดือนนี้" value={`${m.gyms.length}`} sub={`ได้รวม ${formatTHB(m.toGyms)}`} href="/admin/revenue?tab=gyms" />
      </div>

      <Panel>
        <PanelHeader title="ต้องดูแล" />
        {todo.length === 0 && unreliable.length === 0 && lowStars.length === 0 && !(pausedRes.data ?? []).length ? <p className="p-4 text-[15px] text-muted">ไม่มีเรื่องค้าง</p> : (
          <ul className="divide-y divide-line">
            {todo.map((x) => <li key={x.label}><Link href={x.href} className="flex items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-surface-2"><span className="num grid h-6 min-w-6 place-items-center rounded-full bg-yellow-soft px-1.5 text-sm font-semibold">{x.n}</span><span className="flex-1">{x.label}</span><ChevronRight size={16} className="text-muted" aria-hidden /></Link></li>)}
            {unreliable.map(([id, c]) => <li key={`u${id}`}><Link href={`/admin/users/${id}`} className="flex items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-surface-2"><AlertTriangle size={18} className="text-red" aria-hidden /><span className="flex-1">{names.trainer.get(id)} <span className="text-sm text-muted">ไม่มาหรือยกเลิกกระชั้นชิด {c} ครั้งใน 30 วัน</span></span><ChevronRight size={16} className="text-muted" aria-hidden /></Link></li>)}
            {lowStars.map((id) => <li key={`r${id}`}><Link href="/admin/reviews?f=low" className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-surface-2"><AlertTriangle size={18} className="text-yellow" aria-hidden /><span className="flex-1">{names.trainer.get(id)} <span className="text-sm text-muted">คะแนนเฉลี่ยต่ำกว่า 3 ดาว</span></span><RatingLine stats={stats.get(id)!} /></Link></li>)}
            {(pausedRes.data ?? []).map((g) => <li key={`g${g.id}`}><Link href={`/admin/gyms/${g.id}`} className="flex items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-surface-2"><span className="flex-1">{g.name} <span className="text-sm text-muted">ปิดขายในแอปชั่วคราว</span></span><ChevronRight size={16} className="text-muted" aria-hidden /></Link></li>)}
          </ul>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <Panel>
          <PanelHeader title="เทรนเนอร์ยอดขายสูงสุดเดือนนี้" action={<Link href="/admin/revenue?tab=trainers" className="text-sm font-medium text-brand-ink">ทั้งหมด</Link>} />
          {topT.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มียอดขายเดือนนี้</p> : (
            <ol className="divide-y divide-line">
              {topT.map((t, i) => (
                <li key={t.trainerId}>
                  <Link href={`/admin/users/${t.trainerId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <span className="num w-5 text-right font-semibold text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-[15px] font-medium">{names.trainer.get(t.trainerId)}{ranks[i] && <Badge>{RANKS[ranks[i]!].label}</Badge>}</span>
                      <span className="flex flex-wrap items-center gap-2 text-xs text-muted">{t.online.n ? `ออนไลน์ ${t.online.n}` : ""}{t.online.n && t.onsite.n ? " · " : ""}{t.onsite.n ? `ที่ยิม ${t.onsite.n} แพ็ก` : ""}{stats.get(t.trainerId)?.count ? <RatingLine stats={stats.get(t.trainerId)!} className="text-xs" /> : null}</span>
                    </span>
                    <span className="num font-semibold">{formatTHB(t.net)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="ยิมยอดขายสูงสุดเดือนนี้" action={<Link href="/admin/revenue?tab=gyms" className="text-sm font-medium text-brand-ink">ทั้งหมด</Link>} />
          {topG.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มียอดขายเดือนนี้</p> : (
            <ol className="divide-y divide-line">
              {topG.map((g, i) => (
                <li key={g.gymId}>
                  <Link href={`/admin/gyms/${g.gymId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <span className="num w-5 text-right font-semibold text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{names.gym.get(g.gymId)}</span><span className="text-xs text-muted">{[g.day.n && `รายวัน ${g.day.n}`, g.member.n && `สมาชิก ${g.member.n}`, g.pt.n && `PT ${g.pt.n}`, g.trainer.n && `บัตรเทรนเนอร์ ${g.trainer.n}`, g.venue.sessions && `มากับเทรนเนอร์ ${g.venue.sessions} ครั้ง`].filter(Boolean).join(" · ")}</span></span>
                    <span className="num font-semibold">{formatTHB(g.net)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
      <p className="text-xs text-muted">ยอด = สิ่งที่เทรนเนอร์/ยิมได้หลังหักค่าธรรมเนียม (รวมส่วนลดเทศกาลที่ฟิตเป้าออก และโค้ดพาร์ทเนอร์) นับตามเดือนที่ลูกค้าจ่าย</p>
    </div>
  );
}
