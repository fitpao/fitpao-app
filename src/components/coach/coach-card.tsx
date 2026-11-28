import { BadgeCheck, Clock, ExternalLink, Medal, ShieldCheck } from "lucide-react";
import type { CoachCard } from "@/lib/coach-data";
import { RANKS } from "@/lib/rank";
import { RatingLine } from "@/components/reviews/stars";
import { Avatar, Badge } from "@/components/ui/misc";

/** the photo, or initials when there is none */
export function CoachPhoto({ name, url, size = 96 }: { name: string; url: string | null; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- the approved photo from the public bucket
  return url ? <img src={url} alt={`รูปของ ${name}`} width={size} height={size} className="shrink-0 rounded-full object-cover ring-4 ring-surface" style={{ width: size, height: size }} /> : <Avatar name={name} size={size} />;
}

/** what clients see: shared by the public page and the trainer's own preview */
export function CoachCardView({ c }: { c: CoachCard }) {
  return (
    <div className="flex flex-col gap-5">
      {/* the trainer's own cover (README 6.43) */}
      {c.coverUrl && <div role="img" aria-label={`รูป cover ของ${c.name}`} data-cover="" className="-mx-5 -mt-5 -mb-16 h-36 rounded-t-[16px] bg-surface-2 bg-cover bg-center" style={{ backgroundImage: `url(${c.coverUrl})` }} />}
      <div className="flex flex-col items-center gap-3 text-center">
        <CoachPhoto name={c.name} url={c.photoUrl} size={112} />
        <div className="flex flex-col items-center gap-1.5">
          <h1 className="text-2xl font-semibold">{c.name}</h1>
          {c.headline && <p className="text-[15px] text-muted">{c.headline}</p>}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <Badge tone="neutral"><Medal size={12} aria-hidden /> {RANKS[c.rank].label}</Badge>
            {c.idVerified && <Badge tone="green"><ShieldCheck size={12} aria-hidden /> ยืนยันตัวตนแล้ว</Badge>}
            {c.years != null && <Badge tone="blue">ประสบการณ์ {c.years} ปี</Badge>}
          </div>
          {c.reviews && <RatingLine stats={c.reviews} />}
        </div>
      </div>

      {c.certs.length > 0 && (
        <section aria-labelledby="certs-h" className="flex flex-col gap-2">
          <h2 id="certs-h" className="text-sm font-semibold text-muted">ใบรับรอง</h2>
          <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
            {c.certs.map((x) => (
              <li key={x.name} className="flex items-center gap-2 px-3 py-2.5 text-[15px]">
                <span className="min-w-0 flex-1 break-words">{x.name}</span>
                {x.verified
                  ? <span className="inline-flex items-center gap-1 text-sm text-green"><BadgeCheck size={16} aria-hidden /> ตรวจแล้ว</span>
                  : <span className="inline-flex items-center gap-1 text-sm text-muted"><Clock size={14} aria-hidden /> ยังไม่ได้ตรวจ</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.specialties.length > 0 && (
        <section aria-labelledby="spec-h" className="flex flex-col gap-2">
          <h2 id="spec-h" className="text-sm font-semibold text-muted">ความเชี่ยวชาญ</h2>
          <div className="flex flex-wrap gap-1.5">{c.specialties.map((s) => <Badge key={s}>{s}</Badge>)}</div>
        </section>
      )}

      {c.about && (
        <section aria-labelledby="about-h" className="flex flex-col gap-2">
          <h2 id="about-h" className="text-sm font-semibold text-muted">เกี่ยวกับโค้ช</h2>
          <p className="text-[15px] break-words whitespace-pre-line">{c.about}</p>
        </section>
      )}

      {c.url && (
        <a href={c.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="inline-flex items-center gap-1.5 self-start text-[15px] font-medium text-brand-ink hover:underline [overflow-wrap:anywhere]">
          <ExternalLink size={16} aria-hidden /> ผลงานและช่องทางของโค้ช
        </a>
      )}
    </div>
  );
}
