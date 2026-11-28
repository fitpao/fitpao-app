import Image from "next/image";
import Link from "next/link";
import { ICON, MARK, WORDMARK, type BrandIcon } from "@/lib/brand-assets";

/** ฟิตเป้า (fitpao) — ชื่อ สโลแกน และสีหลักตาม CI */
export const BRAND = { th: "ฟิตเป้า", en: "fitpao", tagline: "ฟิตตรงเป้า ก้าวไปด้วยกัน", orange: "#FF5A36", navy: "#14345C" } as const;

/** วงแหวนกรมท่า + ลูกศร + จุดส้ม ในกรอบ 208 หน่วย; ไล่เฉดแบบ soft 3D เว้นแต่ส่ง `mono` (สีเดียวบนพื้นเข้ม) */
function MarkShapes({ id, mono }: { id: string; mono?: string }) {
  const navy = mono ?? `url(#${id}n)`;
  return (
    <>
      {!mono && (
        <defs>
          <linearGradient id={`${id}n`} x1="20" y1="8" x2="190" y2="206" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#2B5A90" />
            <stop offset=".5" stopColor={BRAND.navy} />
            <stop offset="1" stopColor="#0D2643" />
          </linearGradient>
          <radialGradient id={`${id}d`} cx=".36" cy=".3" r=".8">
            <stop offset="0" stopColor="#FFA184" />
            <stop offset=".5" stopColor={BRAND.orange} />
            <stop offset="1" stopColor="#DC3F1B" />
          </radialGradient>
        </defs>
      )}
      <path d={MARK.ring} fill="none" stroke={navy} strokeWidth={MARK.ringWidth} strokeLinecap="round" />
      <path d={MARK.arrow} fill="none" stroke={navy} strokeWidth={MARK.arrowWidth} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={MARK.c[0]} cy={MARK.c[1]} r={MARK.dot} fill={mono ? BRAND.orange : `url(#${id}d)`} />
    </>
  );
}

/** สัญลักษณ์อย่างเดียว (ใช้แทนไอคอน "เป้าหมาย" ได้) · id: ใส่เมื่อมีหลายอันขนาดเดียวกันในหน้า และบางอันถูกซ่อน (gradient อ้าง id) */
export function Mark({ size = 32, className = "", id }: { size?: number; className?: string; id?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 208 208" className={className} aria-hidden>
      <MarkShapes id={id ?? `fpm${size}`} />
    </svg>
  );
}

/** โลโก้แนวนอน: สัญลักษณ์ + "fitpao"; `white` สำหรับพื้นกรมท่า (the V5 "FitPao" logo was taken back out in 6.60) */
export function Wordmark({ height = 30, white, className = "" }: { height?: number; white?: boolean; className?: string }) {
  return (
    <svg height={height} width={Math.round((height * WORDMARK.width) / 208)} viewBox={`0 0 ${WORDMARK.width} 208`} role="img" aria-label={`${BRAND.th} (${BRAND.en})`} className={className}>
      <MarkShapes id={`fpw${height}`} mono={white ? "#FFFFFF" : undefined} />
      <path d={WORDMARK.d} fill={white ? "#FFFFFF" : BRAND.navy} />
    </svg>
  );
}

export function Logo({ href = "/", height = 28, white }: { href?: string; height?: number; white?: boolean }) {
  return (
    <Link href={href} className="inline-flex shrink-0 items-center rounded-md" aria-label={`${BRAND.th} หน้าแรก`}>
      <Wordmark height={height} white={white} />
    </Link>
  );
}

/** โลโก้เต็มตามชีต CI: โลโก้ ชื่อไทย สโลแกน */
/** white: the reverse lockup for a navy band (the sign-in pages, README 6.51) */
export function BrandLockup({ height = 56, href, white = false }: { height?: number; href?: string; white?: boolean }) {
  const body = (
    <>
      <Wordmark height={height} white={white} />
      <span className={`mt-2 block font-display text-[28px] leading-tight font-bold ${white ? "text-white" : "text-ink"}`}>{BRAND.th}</span>
      <span className={`block font-display text-[15px] font-medium ${white ? "text-white/85" : "text-ink/85"}`}>{BRAND.tagline}</span>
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

/** ไอคอน 3D จากชีต CI (ตกแต่ง: ข้อความข้าง ๆ บอกความหมายอยู่แล้ว) */
export function Icon3D({ name, size = 40, className = "" }: { name: BrandIcon; size?: number; className?: string }) {
  return (
    <Image
      src={ICON[name]}
      alt=""
      width={size}
      height={size}
      unoptimized
      draggable={false}
      className={`select-none drop-shadow-[0_3px_4px_rgba(20,52,92,0.18)] ${className}`}
    />
  );
}

export type { BrandIcon };

