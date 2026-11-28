import { Icon3D, Mark } from "@/components/brand";
import type { GuideMission } from "@/lib/guide";

/** The mission's 3D icon (the fitpao mark for the invite mission) */
export const GuideIcon = ({ m, size }: { m: Pick<GuideMission, "icon">; size: number }) =>
  m.icon === "mark" ? <Mark size={Math.round(size * 0.8)} /> : <Icon3D name={m.icon} size={size} />;

/** Progress ring "2/6" */
export function GuideRing({ n, total, size = 44 }: { n: number; total: number; size?: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`ทำแล้ว ${n} จาก ${total} ภารกิจ`}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--line)" strokeWidth="3.5" />
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--brand)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(c * n) / total} ${c}`} />
      </svg>
      <span className="num text-xs font-semibold">{n}/{total}</span>
    </span>
  );
}
