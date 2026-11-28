import Image from "next/image";
import Link from "next/link";
import { ICON, LOGO, type BrandIcon } from "@/lib/brand-assets";

/**
 * FitPao (ฟิตเป้า) — names, tagline and the main CI colours (FitPao 6.62, handoff 6.61 tokens.json).
 * `orange` / `navy` are the 6.61 colours, kept only so nothing that may still read them breaks; use purple / deepPurple / lime.
 */
export const BRAND = {
  th: "ฟิตเป้า",
  en: "fitpao",
  name: "FitPao",
  tagline: "ฟิตตรงเป้า ก้าวไปด้วยกัน",
  taglineEn: "TRAIN • EAT • PROGRESS • COACH",
  purple: "#7047EB",
  deepPurple: "#321574",
  lime: "#C7F36B",
  midnight: "#17172B",
  orange: "#FF5A36",
  navy: "#14345C",
} as const;

/**
 * The symbol alone: the "o" of the approved FitPao wordmark (purple ring, lime quarter, purple core). A raster cut from the
 * approved wordmark (public/brand/fitpao-mark.webp) until the vector master is signed off — not a redrawn vector.
 * `id` is accepted for the old SVG version's callers and no longer needed.
 */
export function Mark({ size = 32, className = "", white = false }: { size?: number; className?: string; id?: string; white?: boolean }) {
  return (
    <Image
      src={white ? LOGO.markWhite : LOGO.mark}
      alt=""
      aria-hidden
      width={size}
      height={size}
      unoptimized
      draggable={false}
      className={`shrink-0 select-none ${className}`}
    />
  );
}

/**
 * The approved FitPao wordmark: italic "FitPao", the "o" a target ring with its upper right in lime.
 * Gradient purple on light backgrounds; `white` = the reverse (white letters and ring, lime and core kept), drawn from the
 * same approved raster, for the Deep Purple sidebar and purple bands.
 */
export function Wordmark({ height = 30, white, className = "" }: { height?: number; white?: boolean; className?: string }) {
  return (
    <Image
      src={white ? LOGO.wordmarkWhite : LOGO.wordmark}
      alt={`${BRAND.name} ${BRAND.th}`}
      width={Math.round(height * LOGO.ratio)}
      height={height}
      unoptimized
      priority
      draggable={false}
      className={`block select-none ${className}`}
      style={{ height, width: Math.round(height * LOGO.ratio) }}
    />
  );
}

export function Logo({ href = "/", height = 28, white }: { href?: string; height?: number; white?: boolean }) {
  return (
    <Link href={href} className="inline-flex shrink-0 items-center rounded-md" aria-label={`${BRAND.th} หน้าแรก`}>
      <Wordmark height={height} white={white} />
    </Link>
  );
}

/**
 * The full lockup for sign-in and marketing: the wordmark, TRAIN • EAT • PROGRESS • COACH and the swoosh (approved art),
 * then the Thai name and tagline as live text. `height` = the wordmark's height; `white` = on a purple band.
 */
export function BrandLockup({ height = 56, href, white = false }: { height?: number; href?: string; white?: boolean }) {
  const w = Math.round(height * LOGO.lockupRatioToWordmark);
  const body = (
    <>
      {white ? (
        <Wordmark height={height} white />
      ) : (
        <Image src={LOGO.lockup} alt={`${BRAND.name} ${BRAND.th} — ${BRAND.taglineEn}`} width={w} height={Math.round(w / LOGO.lockupRatio)} unoptimized priority draggable={false} className="block h-auto max-w-full select-none" style={{ width: w }} />
      )}
      <span className={`mt-3 block font-display text-[15px] font-medium ${white ? "text-white/85" : "text-muted"}`}>
        {BRAND.th} · {BRAND.tagline}
      </span>
    </>
  );
  const cls = "mx-auto flex flex-col items-center text-center";
  return href ? (
    <Link href={href} className={`${cls} rounded-2xl`} aria-label={`${BRAND.th} หน้าแรก`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * A Premium Soft 3D icon (decoration: the words next to it say what it is). Each picture is its own light lavender tile
 * (handoff 6.61): on its own it gets rounded corners and a soft shadow; inside an `.icon-tile` it fills the tile.
 */
export function Icon3D({ name, size = 40, className = "" }: { name: BrandIcon; size?: number; className?: string }) {
  return (
    <Image
      src={ICON[name]}
      alt=""
      width={size}
      height={size}
      unoptimized
      draggable={false}
      className={`fp-3d select-none ${className}`}
    />
  );
}

export type { BrandIcon };
