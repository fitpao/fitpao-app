import type { ReactNode } from "react";
import type { BrandIcon } from "@/components/brand";
import { BandArt } from "./band-art";

type Tone = "blue" | "green" | "yellow" | "red" | "neutral";
const tones: Record<Tone, string> = {
  blue: "bg-brand-soft text-brand-ink",
  green: "bg-green-soft text-green",
  yellow: "bg-yellow-soft text-ink",
  red: "bg-red-soft text-red",
  neutral: "bg-surface-2 text-muted",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** พื้นที่เนื้อหา: การ์ดขาว ขอบลาเวนเดอร์บาง มุมโค้ง 18 เงาเบามาก — ใช้แยกกลุ่มข้อมูล ไม่ใช่ตกแต่ง */
export function Panel({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] ${className}`}>{children}</section>;
}

export function PanelHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {action}
    </div>
  );
}

/**
 * A page's title (FitPao 6.62, "Premium Sport Minimal"): the section's Soft 3D tile on the left, the title and its note,
 * the page's actions on the right — on the canvas, no gradient band (a gradient is kept for heroes and service cards).
 * The tile is picked from the page's address (BandArt), so every page gets its section's picture without choosing one.
 */
export function PageHeader({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: BrandIcon }) {
  return (
    <header className="page-head mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      {/* on a phone the title takes the whole row and the page's actions sit under it, so the note isn't squeezed */}
      <div className="flex min-w-0 basis-full items-center gap-3 md:flex-1 md:basis-0 md:gap-4">
        <BandArt icon={icon} />
        <div className="min-w-0">
          <h1 className="text-[24px] leading-tight font-semibold tracking-tight text-ink md:text-[30px]">{title}</h1>
          {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
        </div>
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-[18px] border border-dashed border-[#d6cdf0] bg-surface/60 px-5 py-6">
      <p className="font-medium">{title}</p>
      {body && <p className="text-sm text-muted">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** แถบเทียบเป้า เช่น โปรตีน 142/180 g — สีมีความหมาย: ม่วง = ยังไม่ถึง, เขียว = ถึงเป้า (±10%), แดง = เกินเป้า */
export function TargetBar({ label, value, target, unit }: { label: string; value: number; target: number | null; unit: string }) {
  const ratio = target ? value / target : 0;
  const pct = Math.min(100, ratio * 100);
  const bar = !target ? "bg-series-1" : ratio > 1.1 ? "bg-red" : ratio >= 0.9 ? "bg-green" : "bg-series-1";
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted">{label}</span>
        <span className="num">
          <span className={`font-semibold ${target && ratio > 1.1 ? "text-red" : "text-ink"}`}>{Math.round(value)}</span>
          {target ? <span className="text-muted"> / {target}</span> : null} {unit}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** initials in a circle, or the person's own picture when they added one (src from avatarSrc; README 6.54) */
export function Avatar({ name, size = 36, src }: { name: string; size?: number; src?: string | null }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- a small public picture; next/image would need the storage host configured
    return <img src={src} alt="" aria-hidden width={size} height={size} loading="lazy" decoding="async" className="shrink-0 rounded-full bg-surface-2 object-cover" style={{ width: size, height: size }} />;
  }
  const letters = name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-display text-sm font-semibold text-brand-ink"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {letters}
    </span>
  );
}
