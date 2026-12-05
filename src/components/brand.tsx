import Image from "next/image";
import Link from "next/link";
import { ICON, LOGO, type BrandIcon } from "@/lib/brand-assets";

/** ฟิตเป้า (FitPao) — ชื่อ สโลแกน และสีหลักตาม CI 6.62 (README 6.62) */
export const BRAND = { th: "ฟิตเป้า", en: "fitpao", tagline: "ฟิตตรงเป้า ก้าวไปด้วยกัน", purple: "#7047EB", deep: "#321574", lime: "#C7F36B" } as const;

/** สัญลักษณ์อย่างเดียว: วงแหวนเป้าหมาย (ตัว o ของโลโก้) · `white` สำหรับพื้นม่วงเข้ม · ตกแต่ง (ข้อความข้าง ๆ บอกความหมายอยู่แล้ว) */
export function Mark({ size = 32, className = "", white = false }: { size?: number; className?: string; white?: boolean; /** kept for old callers */ id?: string }) {
  return <Image src={white ? LOGO.markWhite : LOGO.mark} alt="" width={size} height={size} unoptimized draggable={false} className={`select-none ${className}`} aria-hidden />;
}

/** โลโก้ FitPao (ตัวเอียงไล่สีม่วง ตัว o เป็นวงแหวนเป้าหมาย) · `white` สำหรับพื้นม่วงเข้ม */
export function Wordmark({ height = 30, white, className = "" }: { height?: number; white?: boolean; className?: string }) {
  const f = white ? LOGO.wordmarkWhite : LOGO.wordmark;
  return (
    <Image
      src={f.src}
      alt={`${BRAND.th} (FitPao)`}
      width={Math.round((height * f.width) / f.height)}
      height={height}
      unoptimized
      loading="eager"
      draggable={false}
      className={`select-none ${className}`}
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

/** โลโก้เต็ม (TRAIN • EAT • PROGRESS • COACH) + ชื่อไทยและสโลแกน — หน้าเข้าสู่ระบบ / สมัคร · `white` kept for old callers */
export function BrandLockup({ height = 56, href }: { height?: number; href?: string; white?: boolean }) {
  const w = Math.round((height * 1.62 * LOGO.lockup.width) / LOGO.lockup.height);
  const body = (
    <>
      <Image src={LOGO.lockup.src} alt={`${BRAND.th} (FitPao)`} width={w} height={Math.round(height * 1.62)} unoptimized loading="eager" draggable={false} className="h-auto max-w-full select-none" />
      <span className="mt-2 block text-[15px] font-medium text-muted">{BRAND.th} · {BRAND.tagline}</span>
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

/** ไอคอน 3D (ตกแต่ง: ข้อความข้าง ๆ บอกความหมายอยู่แล้ว) */
export function Icon3D({ name, size = 40, className = "" }: { name: BrandIcon; size?: number; className?: string }) {
  return (
    <Image
      src={ICON[name]}
      alt=""
      width={size}
      height={size}
      unoptimized
      draggable={false}
      className={`select-none drop-shadow-[0_3px_4px_rgba(50,21,116,0.16)] ${className}`}
    />
  );
}

export type { BrandIcon };
