import Link from "next/link";
import { Megaphone } from "lucide-react";
import { AD_TONES, daysLeft, GRAPHIC_SIZE, isGraphicBanner, isLive, voucherTitle, type GraphicKind, type AdTone, type CampaignRow, type VoucherRow } from "@/lib/promo";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";

/** a partner's logo, or its first letter on its colour */
export function PartnerMark({ name, color, logo, size = 40 }: { name: string; color: string; logo: string | null; size?: number }) {
  return logo
    ? <img src={logo} alt="" width={size} height={size} className="shrink-0 rounded-[10px] bg-white object-contain" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-[10px] font-semibold text-white" style={{ width: size, height: size, background: color, fontSize: size * 0.45 }}>{[...name.replace(/\(.*\)/, "").trim().replace(/^[เแโใไ]/, "")][0] ?? "?"}</span>;
}

/**
 * A graphic for a promo card (README 6.54–6.55): the picture fills a card the same size as the drawn one it replaces
 * (ad 8:3, campaign 9:4, sponsor 2:1; GRAPHIC_SIZE), with a small label on
 * top — โฆษณา/สปอนเซอร์ for ads and sponsors (always, by the rules for paid content), the days left for a campaign.
 * The card's words go to screen readers through aria-label.
 */
export function PromoGraphic({ src, kind, label, chips, href, sponsored = false, className = "" }: { src: string; kind: GraphicKind; label: string; chips: string[]; href?: string; sponsored?: boolean; className?: string }) {
  const body = (
    <span className={`relative block ${GRAPHIC_SIZE[kind].cls} overflow-hidden rounded-[20px] bg-surface-2 shadow-[var(--shadow-card)] ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the admin's public graphic */}
      <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
      {chips.length > 0 && (
        <span className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
          {chips.map((t) => <span key={t} className="rounded-full bg-[rgba(36,17,78,0.78)] px-2.5 py-0.5 text-[12px] font-semibold text-white backdrop-blur-sm">{t}</span>)}
        </span>
      )}
    </span>
  );
  if (!href) return <span role="img" aria-label={label} className="block">{body}</span>;
  return href.startsWith("/") && !href.startsWith("/go/")
    ? <Link href={href} aria-label={label} className="block">{body}</Link>
    : <a href={href} aria-label={label} className="block" rel={sponsored ? "sponsored" : undefined}>{body}</a>;
}

/** the days-left words on a campaign */
export const campaignWhen = (c: CampaignRow, today: string) => {
  const left = daysLeft(c, today);
  return !isLive(c, today) ? `เริ่ม ${formatThaiDate(c.starts_on, "dayMonth")}` : left === 0 ? "วันสุดท้าย" : `เหลือ ${left} วัน`;
};

/** a campaign banner: the admin's graphic (the whole card), or the campaign's two colours with its words */
export function CampaignBanner({ c, today, joined, partner, banner, href }: { c: CampaignRow; today: string; joined?: number; partner?: string | null; banner?: string | null; href?: string }) {
  const live = isLive(c, today);
  const left = daysLeft(c, today);
  if (banner && isGraphicBanner(c.banner_path)) {
    const pct = `ลด ${c.min_pct === c.max_pct ? c.min_pct : `${c.min_pct}–${c.max_pct}`}%`;
    return <PromoGraphic src={banner} kind="campaign" href={href} chips={[campaignWhen(c, today)]} label={`แคมเปญ ${c.title}${c.subtitle ? ` · ${c.subtitle}` : ""} · ${pct}${partner ? ` · ร่วมกับ ${partner}` : ""}${joined != null ? ` · ร่วม ${joined} ราย` : ""}`} />;
  }
  const body = (
    <div className="relative flex min-h-36 flex-col justify-end gap-1 overflow-hidden rounded-[16px] p-4 text-white" style={{ background: `linear-gradient(135deg, ${c.tone1}, ${c.tone2})` }}>
      {banner && <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />}
      {banner && <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />}
      <span className="relative flex flex-wrap gap-1.5 text-xs font-medium">
        <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur">{!live ? `เริ่ม ${formatThaiDate(c.starts_on, "dayMonth")}` : left === 0 ? "วันสุดท้าย" : `เหลือ ${left} วัน`}</span>
        {c.festival && <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur">เทศกาล · ฟิตเป้าร่วมลด {c.platform_pct}%</span>}
        {partner && <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur">ร่วมกับ {partner}</span>}
      </span>
      <span className="relative text-xl font-semibold">{c.title}</span>
      {c.subtitle && <span className="relative text-sm text-white/90">{c.subtitle}</span>}
      <span className="relative text-sm font-medium">ลด {c.min_pct === c.max_pct ? c.min_pct : `${c.min_pct}–${c.max_pct}`}%{joined != null ? ` · ร่วม ${joined} ราย` : ""}</span>
    </div>
  );
  return href ? <Link href={href} aria-label={`แคมเปญ ${c.title}`}>{body}</Link> : body;
}

/** an ad: always labelled โฆษณา, the owner's name, one button */
export function AdCard({ headline, body, cta, tone, owner, href, compact = false, image = null }: { headline: string; body?: string | null; cta: string; tone: AdTone; owner: string; href?: string; compact?: boolean; /** the admin's graphic (README 6.54) */ image?: string | null }) {
  if (image) return <PromoGraphic src={image} kind="ad" href={href} sponsored chips={[`โฆษณา${owner ? ` · ${owner}` : ""}`]} label={`โฆษณา ${owner}: ${headline}${body ? ` · ${body}` : ""} · ${cta}`} className={compact ? "max-w-sm" : "md:max-w-[560px]"} />;
  const t = AD_TONES[tone] ?? AD_TONES.navy;
  const inner = (
    <div className={`flex items-center gap-3 rounded-[14px] ${compact ? "p-3" : "p-4"}`} style={{ background: t.bg, color: t.fg }}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[11px] font-medium opacity-90"><Megaphone size={12} aria-hidden /><span className="rounded bg-white/25 px-1.5 py-px">โฆษณา</span>{owner}</p>
        <p className={`${compact ? "text-[15px]" : "text-lg"} font-semibold break-words`}>{headline}</p>
        {body && <p className="text-sm break-words opacity-90">{body}</p>}
      </div>
      <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-sm font-semibold" style={{ color: t.bg }}>{cta}</span>
    </div>
  );
  return href ? <a href={href} className="block" rel="sponsored">{inner}</a> : inner;
}

/** a partner's code on offer */
export function VoucherLine({ v, partner, taken }: { v: VoucherRow; partner: { name: string; color: string; logo: string | null }; taken?: number }) {
  const pct = taken != null ? Math.min(100, Math.round((taken / v.quota) * 100)) : null;
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <PartnerMark name={partner.name} color={partner.color} logo={partner.logo} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{voucherTitle(v)} <span className="text-sm font-normal text-muted">· {partner.name}</span></p>
        <p className="text-sm">{v.detail}</p>
        <p className="text-xs text-muted">
          {v.use_at === "app" ? "ใช้ในแอป ระบบใช้ให้เองตอนชำระ" : "ใช้ที่ร้านพาร์ทเนอร์"}{v.min_spend ? ` · ขั้นต่ำ ${formatTHB(v.min_spend)}` : ""}{v.max_off ? ` · ลดสูงสุด ${formatTHB(v.max_off)}` : ""} · ถึง {formatThaiDate(v.ends_on, "short")}
        </p>
        {pct != null && <span className="mt-1 flex items-center gap-2 text-xs text-muted"><span className="h-1 w-24 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className="block h-full bg-brand" style={{ width: `${pct}%` }} /></span>เก็บไปแล้ว {pct}%</span>}
      </div>
    </div>
  );
}
