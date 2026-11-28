import Image from "next/image";
import Link from "next/link";
import { ICON, LOGO, type BrandIcon } from "@/lib/brand-assets";

/** ฟิตเป้า (fitpao) — ชื่อ สโลแกน และสีหลักตาม CI 6.62 (FitPao: Electric Purple / Deep Purple / Energy Lime) */
export const BRAND = { th: "ฟิตเป้า", en: "fitpao", tagline: "ฟิตตรงเป้า ก้าวไปด้วยกัน", purple: "#7047EB", deepPurple: "#321574", lime: "#C7F36B" } as const;

/**
 * The app icon (the ring with the lime segment and the dot, no text) — used where the app itself is meant
 * (install card, the getting-started guide). Not placed in front of the wordmark: the "o" of FitPao already is the symbol.
 * `id` is accepted for older callers (the SVG version needed it) and ignored.
 */
export function Mark({ size = 32, className = "" }: { size?: number; className?: string; id?: string }) {
  return (
    <Image src={LOGO.icon} alt="" aria-hidden width={size} height={size} unoptimized draggable={false}
      className={`shrink-0 select-none rounded-[24%] ${className}`} />
  );
}

/** the FitPao wordmark (gradient purple, the "o" is the target ring); `white` = the reverse for the deep-purple sidebar */
export function Wordmark({ height = 30, white, className = "" }: { height?: number; white?: boolean; className?: string }) {
  return (
    <Image
      src={white ? LOGO.wordmarkWhite : LOGO.wordmark}
      alt={`FitPao ${BRAND.th}`}
      width={Math.round(height * LOGO.wordmarkRatio)}
      height={height}
      unoptimized
      priority
      draggable={false}
      className={`block h-auto max-w-full select-none ${className}`}
      style={{ height, width: "auto" }}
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
 * The full lockup (wordmark, TRAIN • EAT • PROGRESS • COACH, the swoosh) for sign-in and marketing pages.
 * height = the height of the wordmark part, like before; the picture is taller because of the line under it.
 */
export function BrandLockup({ height = 56, href, white = false }: { height?: number; href?: string; white?: boolean }) {
  const h = Math.round(height * 1.62);
  const body = (
    <Image
      src={white ? LOGO.lockupWhite : LOGO.lockup}
      alt={`FitPao ${BRAND.th} — ${BRAND.tagline}`}
      width={Math.round(h * LOGO.lockupRatio)}
      height={h}
      unoptimized
      priority
      draggable={false}
      className="block h-auto max-w-full select-none"
      style={{ height: h, width: "auto" }}
    />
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
 * A Soft 3D icon from the brand set: each picture is its own light tile, so it is shown with rounded corners and,
 * inside an `.icon-tile`, fills the tile (globals.css). Decoration: the words next to it carry the meaning.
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
      className={`fp-icon select-none rounded-[24%] ${className}`}
    />
  );
}

export type { BrandIcon };
