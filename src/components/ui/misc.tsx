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
    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** พื้นที่เนื้อหา: กรอบเส้นบาง ไม่มีเงา — ใช้แยกกลุ่มข้อมูล ไม่ใช่ตกแต่ง */
export function Panel({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`rounded-[10px] border border-line bg-surface ${className}`}>{children}</section>;
}

export function PanelHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {action}
    </div>
  );
}

/**
 * A page's title on a navy band (README 6.56, kept when the look went back to the original in 6.60), with the section's
 * 3D picture on the right. On a phone, when it is the first thing on the page, it runs edge to edge under the navy top bar.
 */
export function PageHeader({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: BrandIcon }) {
  return (
    <header className="page-band mb-5 flex flex-wrap items-end justify-between gap-3">
      <BandArt icon={icon} />
      <div className="relative min-w-0 pr-16 md:pr-24">
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
      </div>
      {/* the action keeps clear of the section picture on the right: its own row on a phone, left of the picture on a computer */}
      {action && <div className="relative flex flex-wrap items-center gap-2 max-md:w-full md:mr-28">{action}</div>}
    </header>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-[10px] border border-dashed border-line px-5 py-6">
      <p className="font-medium">{title}</p>
      {body && <p className="text-sm text-muted">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** แถบเทียบเป้า เช่น โปรตีน 142/180 g — สีมีความหมาย: น้ำเงิน = ยังไม่ถึง, เขียว = ถึงเป้า (±10%), แดง = เกินเป้า */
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
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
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
