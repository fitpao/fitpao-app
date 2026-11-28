import { publicPic } from "@/lib/self-edit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Home, MapPin, Medal, ShieldCheck } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { formatTHB } from "@/lib/format";
import { km, latLngFromText } from "@/lib/geo";
import { RANKS } from "@/lib/rank";
import { DOW, freeStarts, hhmm } from "@/lib/onsite";
import { packPrice, packValidDays, planPrice, type PricingCfg } from "@/lib/pricing";
import { isMember, memberFor, type GymProductKind, type OrderStatus } from "@/lib/gym";
import { todayISO } from "@/lib/dates";
import { findTrainers } from "@/lib/find-data";
import { busyStarts } from "@/lib/onsite-data";
import { myReview, reviewsOf } from "@/lib/review-data";
import { RatingBars, RatingLine, ReviewItem, ReviewSummary } from "@/components/reviews/stars";
import { ReviewForm } from "@/components/reviews/review-form";
import { joinsOf, today as promoToday } from "@/lib/promo-data";
import { campaignPrice } from "@/lib/promo";
import { buyDirect } from "@/actions/onsite";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เทรนเนอร์" };
/** what n sessions cost at this trainer's price (trial for one, unless used; the admin's pack discounts) */
const packPriceOf = (cfg: PricingCfg, p: { rate: number; trial: number }, n: number, trialUsed: boolean, plans: Record<string, number> = {}) =>
  n > 1 && plans[`p${n}`] ? plans[`p${n}`] :
  n === 1 ? (trialUsed ? p.rate : p.trial) : packPrice(p.rate, p.trial, n, cfg);
const when = (t: number) => new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(t));

export default async function TrainerFoundPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ near?: string; error?: string; ok?: string }> }) {
  const me = await requireRole("client");
  const sw = await getSwitches();
  if (!sw.find || !sw.onsite) notFound();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const near = sp.near ? latLngFromText(sp.near) : null;
  const [t] = await findTrainers({ near }, id);
  const cover = t ? ((await createAdminClient().from("coach_profiles").select("cover_path").eq("trainer_id", t.id).maybeSingle()).data?.cover_path as string | null | undefined) : null;
  if (!t) notFound();
  const [cfg, busy, { count: trials }, reviews, mine, { data: myCards }] = await Promise.all([
    getPricing(), busyStarts({ trainer: t.id, client: me.id }),
    createAdminClient().from("session_packs").select("id", { count: "exact", head: true }).eq("client_id", me.id).eq("trainer_id", t.id).eq("kind", "trial").eq("status", "paid"),
    reviewsOf(t.id, { limit: 10 }), myReview(me.id, t.id),
    // the client's memberships: at those gyms no day pass with a trainer (README 6.39)
    createAdminClient().from("gym_orders").select("gym_id, kind, status, starts_on, ends_on").eq("buyer_id", me.id).eq("kind", "member").eq("status", "paid").gte("ends_on", todayISO()),
  ]);
  const memberAt = new Set(((myCards ?? []) as { gym_id: string; kind: GymProductKind; status: OrderStatus; starts_on: string | null; ends_on: string | null }[]).filter((o) => isMember([o], todayISO())).map((o) => o.gym_id));
  const inApp = (g: { partner: boolean; paused?: boolean }) => g.partner && !g.paused;
  const trialUsed = (trials ?? 0) > 0;
  // a campaign the trainer joined lowers the trainer's part of a pack (entry and travel fees stay)
  const joins = sw.ads ? (await joinsOf({ trainers: [t.id] })).get(t.id) ?? [] : [];
  const deal = (list: number) => campaignPrice(list, "pack", joins, promoToday());
  const dealNow = deal(100000);
  const now = Date.now();
  // monthly plans: at a partner gym the client becomes its member for the months (its own price; none if already one)
  // only what this trainer's rank may sell (README 6.35)
  const plans = t.monthly ? cfg.monthly.plans.filter((m) => m.months <= cfg.monthly.maxMonths[t.rank]) : [];
  const sizes = cfg.session.packs.map((p) => p.sessions).filter((n) => n <= cfg.session.maxPack[t.rank]);
  const memberFee = (g: (typeof t.gyms)[number], months: number) => (!inApp(g) || memberAt.has(g.id) ? 0 : memberFor(g.members, months)?.price ?? null);
  const monthlyGyms = plans.length ? t.gyms.filter((g) => memberFee(g, 1) != null) : [];
  const places = [...t.gyms.map((g) => ({ key: g.id, label: g.name, extra: inApp(g) && !memberAt.has(g.id) ? g.venue_fee_satang : 0, extraLabel: "บัตรเข้ายิม 1 วัน", member: memberAt.has(g.id), gym: g.id as string | null })), ...(t.mobile ? [{ key: "mobile", label: `มาหาที่บ้าน${t.mobile.area ? ` (${t.mobile.area})` : ""}`, extra: t.mobile.fee, extraLabel: "ค่าเดินทาง", member: false, gym: null }] : [])];
  return (
    <div className="flex flex-col gap-4">
      <Link href={`/client/find${sp.near ? `?near=${encodeURIComponent(sp.near)}` : ""}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> หาเทรนเนอร์</Link>
      {/* the trainer's own cover (README 6.43) */}
      {cover && <div role="img" aria-label={`รูป cover ของ${t.name}`} data-cover="" className="h-36 rounded-3xl bg-surface-2 bg-cover bg-center md:h-44" style={{ backgroundImage: `url(${publicPic("coach-photos", cover)})` }} />}
      <PageHeader title={t.name} description={t.headline ?? undefined} action={<Link href={`/coach/${t.id}`} className="text-sm font-medium text-brand-ink">ใบรับรองและโปรไฟล์</Link>} />
      <AdminNotice error={sp.error} ok={sp.ok} />
      <Panel className="flex flex-col gap-2 p-4 text-[15px]">
        <p className="flex flex-wrap items-center gap-2"><RatingLine stats={t.reviews} /><Badge tone="neutral"><Medal size={12} aria-hidden /> {RANKS[t.rank].label}</Badge><span className="inline-flex items-center gap-1 text-sm text-muted"><ShieldCheck size={15} aria-hidden />ยืนยันตัวตนกับฟิตเป้าแล้ว</span></p>
        {t.specialties.length > 0 && <div className="flex flex-wrap gap-1.5">{t.specialties.map((s) => <Badge key={s}>{s}</Badge>)}</div>}
        {t.about && <p className="whitespace-pre-line">{t.about}</p>}
      </Panel>

      <Panel>
        <PanelHeader title="ราคา" />
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            {/* a row per pack (the admin may sell many sizes, README 6.36), a column per place */}
            <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-medium">แพ็ก</th>{places.map((p) => <th key={p.key} className="px-2 py-2 font-medium">{p.label}{p.extra ? <span className="block font-normal">รวม{p.extraLabel} {formatTHB(p.extra)}/ครั้ง</span> : p.member ? <span className="block font-normal text-green">สมาชิกยิมนี้ ไม่เสียค่าเข้า</span> : null}</th>)}</tr></thead>
            <tbody>
              {sizes.map((n) => (
                <tr key={n} className="border-t border-line">
                  <td className="px-4 py-2">{n === 1 ? (trialUsed ? "1 ครั้ง" : "ทดลอง 1 ครั้ง") : `${n} ครั้ง`}<span className="block text-xs text-muted">ใช้ภายใน {packValidDays(cfg, n)} วัน</span></td>
                  {places.map((p) => {
                    const list = packPriceOf(cfg, t.price, n, trialUsed, t.plans), d = deal(list);
                    return <td key={p.key} className="num px-2 py-2">{d.pct ? <><span className="block">{formatTHB(d.price + p.extra * n)}</span><s className="text-xs text-muted">{formatTHB(list + p.extra * n)}</s></> : formatTHB(list + p.extra * n)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {dealNow.pct > 0 && <p className="border-t border-line bg-green-soft px-4 py-2 text-sm text-green">แคมเปญ {dealNow.campaignTitle}: ลดค่าเทรน {dealNow.pct}% (ไม่รวมค่าเข้ายิม/ค่าเดินทาง)</p>}
        {places.some((p) => p.gym && p.extra) && <p className="border-t border-line px-4 py-2 text-xs text-muted">ที่ยิมพาร์ทเนอร์ ราคารวมบัตรเข้ายิม 1 วันของยิม (ราคาเดียวกับลูกค้าทั่วไป) ทุกครั้งรวมครั้งทดลอง ยิมได้รับหลังเทรน · เป็นสมาชิกยิมนั้นอยู่แล้วไม่เสีย</p>}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">ครั้งละ 60 นาที · วันใช้ได้นับจากวันจ่าย · ยกเลิกนัดฟรีก่อน 12 ชั่วโมง{cfg.session.coolingOffDays > 0 ? ` · เปลี่ยนใจคืนเต็มภายใน ${cfg.session.coolingOffDays} วันถ้ายังไม่ได้เทรน` : ""} · ป่วยขอขยายเวลาได้ · ไม่มีทดลองฟรี</p>
      </Panel>

      {monthlyGyms.length > 0 && t.monthly && (
        <Panel>
          <PanelHeader title="เหมารายเดือน (ที่ยิม)" />
          <p className="px-4 pt-3 text-[15px]">เทรนได้ทุกวันที่เทรนเนอร์สอน วันละ 1 ครั้ง (60 นาที) จนครบเดือน · ที่ยิมพาร์ทเนอร์ได้บัตรสมาชิกยิมตามจำนวนเดือนด้วย เข้ายิมวันอื่นได้</p>
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead><tr className="text-left text-xs text-muted"><th className="px-4 py-2 font-medium">ที่ไหน</th>{plans.map((m) => <th key={m.months} className="px-2 py-2 font-medium">{m.months} เดือน{m.off ? <span className="block font-normal text-green">ลด {m.off}%</span> : null}</th>)}</tr></thead>
              <tbody>
                {monthlyGyms.map((g) => (
                  <tr key={g.id} className="border-t border-line">
                    <td className="px-4 py-2">{g.name}{memberAt.has(g.id) ? <span className="block text-xs text-green">สมาชิกยิมนี้อยู่แล้ว</span> : memberFee(g, 1) ? <span className="block text-xs text-muted">รวมสมาชิกยิม</span> : null}</td>
                    {plans.map((m) => {
                      const list = t.plans[`m${m.months}`] ?? planPrice(t.monthly!.perMonth, m), d = deal(list), venue = memberFee(g, m.months) ?? 0;
                      return <td key={m.months} className="num px-2 py-2">{d.pct ? <><span className="block">{formatTHB(d.price + venue)}</span><s className="text-xs text-muted">{formatTHB(list + venue)}</s></> : formatTHB(list + venue)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">ใช้ได้ตามจำนวนเดือนนับจากวันจ่าย · เฉพาะที่ยิม ไม่รวมมาหาที่บ้าน · ยกเลิกนัดฟรีก่อน 12 ชั่วโมง</p>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="เวลาสอน" />
        <ul className="divide-y divide-line">
          {places.map((p) => {
            const free = freeStarts(t.slots, p.gym, busy, now, 7, now).slice(0, 4);
            const hours = t.slots.filter((s) => s.gym_id === p.gym).map((s) => `${DOW[s.dow].slice(0, 2)} ${hhmm(s.start_min)}–${hhmm(s.end_min)}`);
            const g = t.gyms.find((x) => x.id === p.gym);
            return (
              <li key={p.key} className="flex flex-col gap-1 px-4 py-3 text-[15px]">
                <p className="flex items-center gap-1.5 font-medium">{p.gym ? <MapPin size={15} aria-hidden /> : <Home size={15} aria-hidden />}{p.label}{g?.away != null ? <span className="text-sm text-muted">· {km(g.away)}</span> : null}</p>
                <p className="text-sm text-muted">{hours.join(" · ")}</p>
                {free.length > 0 && <p className="text-sm">ว่าง: {free.map(when).join(" · ")}</p>}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel id="reviews">
        <PanelHeader title={`รีวิว${t.reviews.count ? ` (${t.reviews.count})` : ""}`} />
        {t.reviews.count > 0 && (
          <div className="grid grid-cols-1 items-center gap-4 border-b border-line p-4 sm:grid-cols-[auto_1fr]">
            <ReviewSummary stats={t.reviews} />
            <RatingBars stats={t.reviews} />
          </div>
        )}
        {reviews.length > 0 ? <ul>{reviews.map((r) => <ReviewItem key={r.id} r={r} trainerName={t.name} />)}</ul> : <p className="px-4 py-3 text-sm text-muted">ยังไม่มีรีวิว</p>}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">รีวิวจากลูกค้าที่เทรนกับเทรนเนอร์คนนี้จริงเท่านั้น (เทรนเสร็จอย่างน้อย 1 ครั้ง หรือโค้ชออนไลน์ครบ 7 วัน) เทรนเนอร์แก้หรือลบรีวิวไม่ได้</p>
        {(mine.can || mine.mine) && (
          <div className="border-t border-line p-4">
            <p className="mb-2 font-medium">{mine.mine ? "รีวิวของคุณ" : "ให้คะแนนเทรนเนอร์คนนี้"}</p>
            {mine.mine?.hidden_at && <p className="mb-2 rounded-md bg-yellow-soft px-3 py-2 text-sm">รีวิวนี้ถูกซ่อน: {mine.mine.hide_reason}</p>}
            <ReviewForm trainerId={t.id} back={`/client/find/${t.id}`} initial={mine.mine} />
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ซื้อแพ็ก" />
        <form action={buyDirect} className="flex flex-col gap-3 p-4">
          <input type="hidden" name="trainer_id" value={t.id} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Label>ที่ไหน<Select name="where" required>{places.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select></Label>
            <Label hint={monthlyGyms.length ? "เหมาเดือนเฉพาะที่ยิมที่มีในตารางด้านบน" : undefined}>
              แพ็ก
              <Select name="sessions" defaultValue={sizes.includes(10) ? "10" : "1"}>
                <optgroup label="เป็นครั้ง">{sizes.map((n) => <option key={n} value={n}>{n === 1 ? (trialUsed ? "1 ครั้ง" : "ทดลอง 1 ครั้ง") : `${n} ครั้ง`}</option>)}</optgroup>
                {monthlyGyms.length > 0 && <optgroup label="เหมารายเดือน (ที่ยิม)">{plans.map((m) => <option key={m.months} value={`m${m.months}`}>เหมา {m.months} เดือน</option>)}</optgroup>}
              </Select>
            </Label>
          </div>
          {t.mobile && (
            <details className="rounded-md border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">ถ้าเลือก “มาหาที่บ้าน” ใส่สถานที่ (เทรนเนอร์เห็นหลังจ่ายแล้วเท่านั้น)</summary>
              <div className="mt-2 flex flex-col gap-2">
                <Label>ชื่อสถานที่<Input name="place_label" maxLength={80} placeholder="เช่น คอนโด / บ้าน" /></Label>
                <Label>ที่อยู่และจุดนัด<Input name="place_address" maxLength={300} /></Label>
                <Label hint={`ต้องอยู่ในรัศมี ${t.mobile.radiusKm} กม. ของพื้นที่ที่เทรนเนอร์รับ`}>ตำแหน่ง (พิกัดหรือลิงก์ Google Maps)<Input name="place_map" maxLength={500} placeholder="13.7563, 100.5018" /></Label>
              </div>
            </details>
          )}
          <div><SubmitButton>ไปจ่ายเงิน</SubmitButton></div>
          <p className="text-xs text-muted">จ่ายผ่านแอปเท่านั้น ไม่โอนตรงให้เทรนเนอร์ คืนเงินครั้งที่ไม่ได้ใช้ได้ตามนโยบายของฟิตเป้า</p>
        </form>
      </Panel>
    </div>
  );
}
