import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Medal } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { formatTHB } from "@/lib/format";
import { validText } from "@/lib/onsite";
import { getPricing } from "@/lib/pricing-data";
import { onsiteProfile } from "@/lib/onsite-data";
import { loadOffer, quoteOffer } from "@/lib/payments/onsite-packs";
import { buyOffer } from "@/actions/onsite";
import { Logo } from "@/components/brand";
import { AdminNotice } from "@/components/admin/notice";
import { Badge } from "@/components/ui/misc";
import { Input, Label } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "แพ็กเทรนที่ยิม" };

/** the link a trainer shares: anyone can look; buying needs a client account (and the offer's client, if set) */
export default async function OfferPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!(await getSwitches()).onsite) notFound();
  const offer = await loadOffer(id);
  if (!offer) notFound();
  const me = await getCurrentProfile();
  const closed = !!offer.closed_at || Date.parse(offer.expires_at) < Date.now() || !offer.ready;
  const [quoted, prof, cfg] = await Promise.all([quoteOffer(offer, me?.id ?? "00000000-0000-0000-0000-000000000000"), onsiteProfile(offer.trainer.id), getPricing()]);
  const next = `/onsite/o/${offer.id}`;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-4 py-6">
      <Logo href="/" />
      <AdminNotice error={sp.error} />
      <section className="flex flex-col gap-3 rounded-[16px] border border-line bg-surface p-5">
        <p className="text-sm text-muted">แพ็กเทรนตัวต่อตัวที่ยิม</p>
        <h1 className="text-2xl font-semibold">{offer.trainer.full_name}</h1>
        {prof?.headline && <p className="text-[15px]">{prof.headline}</p>}
        {prof?.specialties.length ? <div className="flex flex-wrap gap-1.5">{prof.specialties.map((x) => <Badge key={x}>{x}</Badge>)}</div> : null}
        <p className="flex items-center gap-1.5 text-[15px]"><MapPin size={16} className="text-muted" aria-hidden />{offer.gym ? `${offer.gym.name}${offer.gym.area ? ` · ${offer.gym.area}` : ""}` : `เทรนเนอร์ไปหาที่สถานที่ของคุณ${offer.mobile?.area ? ` (${offer.mobile.area}` : " ("}รัศมี ${offer.mobile?.radiusKm ?? "-"} กม.)`}</p>
        <p className="flex items-center gap-1.5 text-sm text-muted"><Medal size={16} aria-hidden />ยืนยันตัวตนกับฟิตเป้าแล้ว</p>
        {offer.note && <p className="rounded-md bg-surface-2 px-3 py-2 text-[15px]">{offer.note}</p>}
        {"error" in quoted ? (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-[15px]">{quoted.error}</p>
        ) : (() => { const q = quoted; return (<>
        <dl className="num grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-line pt-3 text-[15px]">
          <dt>{q.kind === "trial" ? "ทดลองครั้งแรก 1 ครั้ง" : q.kind === "monthly" ? `เหมา ${q.sessions} เดือน เทรนได้ทุกวัน วันละ 1 ครั้ง${q.planOff ? ` (ลด ${q.planOff}%)` : ""}` : `${q.sessions} ครั้ง ครั้งละ 60 นาที`}</dt><dd className="text-right">{formatTHB(q.list)}</dd>
          {q.pct > 0 && <><dt className="text-green">ส่วนลดแคมเปญ {q.campaignTitle} {q.pct}%</dt><dd className="text-right text-green">−{formatTHB(q.list - q.price - q.off)}</dd></>}
          {q.off > 0 && <><dt className="text-green">โค้ดพาร์ทเนอร์ (ใช้ให้อัตโนมัติ)</dt><dd className="text-right text-green">−{formatTHB(q.off)}</dd></>}
          {q.venue > 0 && <><dt>ค่าเข้ายิม {formatTHB(q.venue / q.sessions)} × {q.sessions}{q.kind === "monthly" ? " เดือน" : ""}</dt><dd className="text-right">{formatTHB(q.venue)}</dd></>}
          {q.travel > 0 && <><dt>ค่าเดินทางเทรนเนอร์ {formatTHB(q.travel / q.sessions)} × {q.sessions}</dt><dd className="text-right">{formatTHB(q.travel)}</dd></>}
          <dt className="font-semibold">รวม</dt><dd className="text-right text-lg font-semibold">{formatTHB(q.total)}</dd>
        </dl>
        <p className="text-xs text-muted">{validText(cfg, q)} · นัดเวลาเองในแอป ยกเลิกฟรีก่อนนัด 12 ชั่วโมง · {cfg.session.coolingOffDays > 0 ? `เปลี่ยนใจคืนเต็มภายใน ${cfg.session.coolingOffDays} วันถ้ายังไม่ได้เทรน` : "คืนเงินตามนโยบายของฟิตเป้า"} · ป่วยหรือบาดเจ็บขอขยายเวลาได้ · จ่ายผ่านแอปเท่านั้น ไม่โอนตรงให้เทรนเนอร์</p>
        {closed ? (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-[15px]">ลิงก์นี้ปิดแล้วหรือหมดอายุ ขอลิงก์ใหม่จากเทรนเนอร์</p>
        ) : !me ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`/login?next=${encodeURIComponent(next)}`} className={buttonClass("primary")}>เข้าสู่ระบบเพื่อซื้อ</Link>
            <Link href="/register" className={buttonClass("secondary")}>สมัครสมาชิก</Link>
            <p className="w-full text-xs text-muted">สมัครเสร็จแล้ว กลับมาเปิดลิงก์นี้อีกครั้งเพื่อจ่าย</p>
          </div>
        ) : me.role !== "client" ? (
          <p className="text-sm text-muted">ซื้อได้เฉพาะบัญชีลูกค้า</p>
        ) : (
          <form action={buyOffer} className="flex flex-col gap-3">
            <input type="hidden" name="offer_id" value={offer.id} />
            {offer.mode === "mobile" && (
              <fieldset className="flex flex-col gap-2 rounded-md border border-line p-3">
                <legend className="px-1 text-sm font-medium">สถานที่เทรน (เทรนเนอร์เห็นหลังคุณจ่ายแล้วเท่านั้น)</legend>
                <Label>ชื่อสถานที่<Input name="place_label" required minLength={2} maxLength={80} placeholder="เช่น คอนโด / บ้าน / ฟิตเนสในคอนโด" /></Label>
                <Label>ที่อยู่และจุดนัด<Input name="place_address" required minLength={5} maxLength={300} placeholder="อาคาร ชั้น ห้อง หรือจุดสังเกต" /></Label>
                <Label hint="ใน Google Maps กดค้างที่ตำแหน่งแล้วคัดลอกพิกัด หรือกด แชร์ แล้ววางลิงก์">ตำแหน่ง (พิกัดหรือลิงก์ Google Maps)<Input name="place_map" required maxLength={500} placeholder="13.7563, 100.5018" /></Label>
              </fieldset>
            )}
            <SubmitButton className="w-full">จ่าย {formatTHB(q.total)}</SubmitButton>
          </form>
        )}
        </>); })()}
      </section>
    </main>
  );
}
