"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Icon3D, Mark, type BrandIcon } from "@/components/brand";

/**
 * Every page of the client app in one grid (ของฉัน, เทรนออนไลน์ and เทรนออนไซด์ together; back in 6.61 as the default), like a super-app's
 * service grid: on a phone two rows of five that swipe sideways a page at a time, with a bar showing which page;
 * on a wide screen all of them at once.
 */
export interface ServiceItem { href: string; label: string; icon: BrandIcon | "goal"; badge?: number; /** something new, no count */ dot?: boolean; /** read out after the label (the coach's name on เทรนเนอร์ของฉัน) */ hint?: string }

/** where: the phone pages or the wide grid (each draws its own Mark, so one hidden copy can't blank the other) */
function Tile({ s, where }: { s: ServiceItem; where: "m" | "d" }) {
  return (
    <Link href={s.href} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-0.5 py-1.5 text-center">
      <span className="icon-tile relative grid size-14 place-items-center rounded-[18px] transition-transform group-hover:-translate-y-0.5">
        {s.icon === "goal" ? <Mark size={32} id={`fpm-grid-${where}`} /> : <Icon3D name={s.icon} size={40} />}
        {s.badge ? (
          <span className="num absolute -top-1.5 -right-1.5 min-w-5 rounded-full border-2 border-surface bg-red px-1 text-center text-[11px] leading-4 font-semibold text-on-accent">
            {s.badge > 9 ? "9+" : s.badge}
          </span>
        ) : s.dot ? <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-surface bg-red" aria-hidden /> : null}
      </span>
      {/* a label with a line break (เทรนเนอร์\nของฉัน) shows as two lines; the rest stay on one line, cut with … */}
      <span className={`relative max-w-full overflow-hidden text-[11px] leading-tight min-[380px]:text-[11.5px] font-semibold tracking-[-0.01em] ${s.label.includes("\n") ? "whitespace-pre" : "text-ellipsis whitespace-nowrap"}`}>{s.label}{s.hint ? <span className="sr-only"> ({s.hint})</span> : null}{s.badge ? <span className="sr-only"> ({s.badge} รายการ)</span> : null}</span>
    </Link>
  );
}

export function AllServices({ items }: { items: ServiceItem[] }) {
  const PER = 10;
  const pages = Array.from({ length: Math.ceil(items.length / PER) }, (_, i) => items.slice(i * PER, i * PER + PER));
  const [page, setPage] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  return (
    <nav aria-label="เมนูทั้งหมด" className="rounded-[10px] border border-line bg-surface px-2 pt-3 pb-2.5 md:px-4">
      <div className="md:hidden">
        <div
          ref={strip}
          onScroll={(e) => setPage(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
        >
          {pages.map((pg, i) => (
            <ul key={i} className="grid w-full shrink-0 snap-start grid-cols-5 content-start gap-y-2" aria-label={pages.length > 1 ? `หน้า ${i + 1} จาก ${pages.length}` : undefined}>
              {pg.map((s) => <li key={s.href + s.label} className="min-w-0"><Tile s={s} where="m" /></li>)}
            </ul>
          ))}
        </div>
        {pages.length > 1 && (
          <div className="mt-2 flex justify-center gap-1.5" aria-hidden>
            {pages.map((_, i) => (
              <button key={i} type="button" tabIndex={-1} onClick={() => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" })}
                className={`h-1.5 rounded-full transition-all ${i === page ? "w-7 bg-brand" : "w-4 bg-line"}`} />
            ))}
          </div>
        )}
      </div>
      <ul className="hidden grid-cols-8 gap-y-3 md:grid lg:grid-cols-10">
        {items.map((s) => <li key={s.href + s.label} className="min-w-0"><Tile s={s} where="d" /></li>)}
      </ul>
    </nav>
  );
}
