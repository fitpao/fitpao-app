import Link from "next/link";
import { ChevronRight, Clock, TicketPercent } from "lucide-react";
import { getSwitches } from "@/lib/switches";
import { daysLeft, isGraphicBanner, isLive, voucherTitle } from "@/lib/promo";
import { adsFor, codesOnOffer, openCampaigns, partners, promoUrl, today } from "@/lib/promo-data";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { collectCode } from "@/actions/promo";
import { AdCard, PartnerMark, PromoGraphic, campaignWhen } from "@/components/promo/cards";
import { SubmitButton } from "@/components/ui/submit-button";

/**
 * The client home's ดีลพิเศษ (README 6.49): a partner's sponsored banner, the running campaigns and the partners' codes
 * (each a row that slides sideways; the deals page lists everything), then one home ad. Only while the ads switch is on.
 * The paid trainers and gyms ("search" placement) sit inside the find lists (README 6.43); the online page carries none.
 */
export async function HomeDeals({ clientId }: { clientId: string }) {
  if (!(await getSwitches()).ads) return null;
  const t = today();
  const [camps, ads, ps, offer] = await Promise.all([openCampaigns(), adsFor("home", clientId, 1), partners(), codesOnOffer(clientId)]);
  // a brand partner with a code running now gets the sponsored banner; the artwork carries no brand of its own.
  // The card's navy is the artwork's own edge colour, so a wide card shows no seam where the picture starts.
  const sponsor = offer.find((o) => o.partner?.kind === "brand" && o.partner.active);
  if (!camps.length && !ads.length && !offer.length) return null;
  return (
    <section aria-labelledby="deals-h" className="-mx-4 flex flex-col gap-3 md:mx-0">
      <div className="flex items-baseline justify-between px-4 md:px-0">
        <h2 id="deals-h" className="fp-bar text-[20px] font-semibold">ดีลพิเศษ</h2>
        <Link href="/client/deals" className="text-sm font-medium text-brand-ink">ดูทั้งหมด</Link>
      </div>

      {sponsor?.partner?.sponsor_path && (
        // the admin's own sponsor graphic (README 6.54), always labelled
        <div className="px-4 md:px-0">
          <PromoGraphic src={promoUrl(sponsor.partner.sponsor_path)!} kind="sponsor" href="/client/deals" sponsored chips={["โฆษณา · สปอนเซอร์"]} label={`สปอนเซอร์ ${sponsor.partner.name} · ${voucherTitle(sponsor.v)}`} className="md:max-w-[560px]" />
        </div>
      )}
      {sponsor && !sponsor.partner?.sponsor_path && (
        <div className="px-4 md:px-0">
          <Link href="/client/deals" aria-label={`สปอนเซอร์ ${sponsor.partner!.name} · ${voucherTitle(sponsor.v)}`}
            className="relative flex min-h-[176px] overflow-hidden rounded-[20px] p-4 text-white md:min-h-[200px] md:p-5"
            style={{ backgroundColor: "#24114e", backgroundImage: "linear-gradient(90deg, #24114e 0%, rgba(36,17,78,0.92) 40%, rgba(36,17,78,0) 70%), url('/brand/v5/sponsor-bottle.webp')", backgroundRepeat: "no-repeat", backgroundSize: "100% 100%, auto 100%", backgroundPosition: "0 0, right center" }}>
            <span className="relative flex max-w-[62%] flex-col items-start gap-2">
              <span className="flex items-center gap-1.5 text-[12px]"><span className="rounded-full bg-brand px-2 py-0.5 font-semibold text-on-brand">โฆษณา</span><span className="text-white/85">สปอนเซอร์</span></span>
              <span className="rounded-md bg-white/90 px-2 py-0.5 text-[12px] font-semibold text-navy">{sponsor.partner!.name}</span>
              <span className="font-display text-[20px] leading-tight font-semibold">พร้อมสำหรับ<br />ทุกเป้าหมาย</span>
              <span className="text-[13px] text-white/85">{voucherTitle(sponsor.v)} · {sponsor.v.use_at === "app" ? "ใช้ในแอป" : "ใช้ที่ร้าน"}</span>
              <span className="btn-3d mt-auto inline-flex h-10 items-center gap-1 rounded-full px-4 text-[14px]">ดูรายละเอียด<ChevronRight size={16} aria-hidden /></span>
            </span>
          </Link>
        </div>
      )}

      {camps.length > 0 && (
        <ul aria-label="แคมเปญพิเศษ" className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 md:scroll-px-0 md:px-0">
          {camps.map((c) => {
            const live = isLive(c, t);
            const left = daysLeft(c, t);
            const banner = promoUrl(c.banner_path);
            const partner = ps.find((p) => p.id === c.partner_id)?.name;
            return (
              <li key={c.id} className="w-[82vw] max-w-[360px] shrink-0 snap-start md:w-[360px]">
                {banner && isGraphicBanner(c.banner_path) ? (
                  <PromoGraphic src={banner} kind="campaign" href="/client/deals" chips={[campaignWhen(c, t)]} label={`แคมเปญ ${c.title}${c.subtitle ? ` · ${c.subtitle}` : ""} · ลด ${c.min_pct === c.max_pct ? c.min_pct : `${c.min_pct}–${c.max_pct}`}%${partner ? ` · ร่วมกับ ${partner}` : ""}`} />
                ) : (
                <Link href="/client/deals" aria-label={`แคมเปญ ${c.title}`} className="relative flex min-h-40 flex-col justify-end gap-1 overflow-hidden rounded-[20px] p-4 text-white" style={{ background: `linear-gradient(135deg, ${c.tone1}, ${c.tone2})` }}>
                  {banner && <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />}
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />
                  <span className="relative flex flex-wrap gap-1.5 text-xs font-medium">
                    <span className="flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 backdrop-blur"><Clock size={12} aria-hidden />{!live ? `เริ่ม ${formatThaiDate(c.starts_on, "dayMonth")}` : left === 0 ? "วันสุดท้าย" : `เหลือ ${left} วัน`}</span>
                    {c.festival && <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur">เทศกาล · ฟิตเป้าร่วมลด {c.platform_pct}%</span>}
                    {partner && <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur">ร่วมกับ {partner}</span>}
                  </span>
                  <span className="relative text-xl font-semibold">{c.title}</span>
                  {c.subtitle && <span className="relative line-clamp-1 text-sm text-white/90">{c.subtitle}</span>}
                  <span className="relative mt-1 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-white px-3 py-1 text-[13px] font-semibold text-brand-ink">ลด {c.min_pct === c.max_pct ? c.min_pct : `${c.min_pct}–${c.max_pct}`}%</span>
                    <span className="inline-flex items-center gap-0.5 text-[14px] font-semibold">ดูดีล<ChevronRight size={15} aria-hidden /></span>
                  </span>
                </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {offer.length > 0 && (
        <div className="mx-4 overflow-hidden rounded-[20px] bg-brand-soft md:mx-0" role="group" aria-labelledby="codes-h">
          <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-2.5">
            <TicketPercent size={20} className="shrink-0 text-brand-ink" aria-hidden />
            <h3 id="codes-h" className="min-w-0 flex-1 text-[16px] leading-tight font-semibold">โค้ดจากพาร์ทเนอร์</h3>
            <Link href="/client/deals" className="shrink-0 rounded-full bg-surface px-3 py-1.5 text-[13px] font-semibold text-brand-ink shadow-sm">ดูทั้งหมด</Link>
          </div>
          <ul aria-label="โค้ดส่วนลดจากพาร์ทเนอร์" className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-4">
            {offer.map(({ v, partner, taken, mine }) => {
              const gone = taken >= v.quota;
              return (
                <li key={v.id} className="flex w-[290px] shrink-0 snap-start items-center gap-3 rounded-[16px] bg-surface p-3 shadow-[var(--shadow-card)]">
                  <PartnerMark name={partner!.name} color={partner!.color} logo={promoUrl(partner!.logo_path)} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[16px] leading-tight font-semibold text-brand-ink">{voucherTitle(v)}</p>
                    <p className="num truncate text-[12px] text-muted">{v.min_spend ? `ขั้นต่ำ ${formatTHB(v.min_spend)}` : "ไม่มีขั้นต่ำ"} · ถึง {formatThaiDate(v.ends_on, "short")}</p>
                    <p className="truncate text-[12px]">{partner!.name} · {v.use_at === "app" ? "ใช้ในแอป" : "ใช้ที่ร้าน"}</p>
                  </div>
                  {mine ? <span className="shrink-0 text-[13px] font-semibold text-green">{mine.used_at ? "ใช้แล้ว" : "เก็บแล้ว"}</span>
                    : gone ? <span className="shrink-0 text-[13px] text-muted">หมดแล้ว</span>
                    : <form action={collectCode} className="shrink-0"><input type="hidden" name="voucher_id" value={v.id} /><input type="hidden" name="from" value="home" /><SubmitButton size="sm" aria-label={`เก็บโค้ด ${voucherTitle(v)} ${partner!.name}`}>เก็บ</SubmitButton></form>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {ads.map((a) => <div key={a.id} className="px-4 md:px-0"><AdCard headline={a.headline} body={a.body} cta={a.cta} tone={a.tone} owner={a.owner} href={a.href} image={promoUrl(a.image_path)} /></div>)}
    </section>
  );
}
