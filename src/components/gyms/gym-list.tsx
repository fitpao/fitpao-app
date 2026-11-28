import { publicPic } from "@/lib/self-edit";
import Link from "next/link";
import { ChevronRight, Clock, MapPin } from "lucide-react";
import { formatTHB } from "@/lib/format";
import { KIND_LABEL, POLICY, type GymProductKind } from "@/lib/gym";
import type { PublicGym } from "@/lib/gym-data";
import { Badge } from "@/components/ui/misc";

/**
 * partner gyms a buyer can open (sorted by name; "near me" comes with step 4). `ads`: gyms in a paid place (README 6.43)
 * → the ad's link (counts the click) and a small "โฆษณา", otherwise the same row
 */
export function GymList({ gyms, base, showPolicy, deals, ads }: { gyms: (PublicGym & { from: number | null; kinds: string[] })[]; base: string; showPolicy?: boolean; deals?: Map<string, { pct: number; title: string }>; ads?: Map<string, string> }) {
  if (!gyms.length) return <p className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 text-[15px] text-muted">ยังไม่มียิมพาร์ทเนอร์ที่เปิดขายในแอป</p>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
      {gyms.map((g) => (
        <li key={g.id}>
          <Link href={ads?.get(g.id) ?? `${base}/${g.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2" data-ad={ads?.has(g.id) ? "" : undefined}>
            {g.logo_path
              ? <span className="size-11 shrink-0 rounded-xl border border-line bg-surface-2 bg-cover bg-center" style={{ backgroundImage: `url(${publicPic("gym-photos", g.logo_path)})` }} aria-hidden />
              : <span className="icon-tile grid size-11 shrink-0 place-items-center rounded-xl text-navy"><MapPin size={22} aria-hidden /></span>}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold">{g.name}{ads?.has(g.id) && <span className="text-xs font-medium text-muted">โฆษณา</span>}{showPolicy && <Badge tone={g.trainer_policy === "closed" ? "red" : g.trainer_policy === "pass" ? "yellow" : "green"}>{POLICY[g.trainer_policy].short} {g.trainer_policy === "member" ? "สมาชิกใช้ได้" : g.trainer_policy === "pass" ? "ต้องมีบัตรเทรนเนอร์" : "ไม่รับเทรนเนอร์ข้างนอก"}</Badge>}</span>
              <span className="block text-sm text-muted">{[g.area, g.kinds.map((k) => KIND_LABEL[k as GymProductKind]).join(" · ")].filter(Boolean).join(" · ")}</span>
              {g.open_hours && <span className="flex items-center gap-1 text-xs text-muted"><Clock size={12} aria-hidden />{g.open_hours}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end">
              {g.from != null && <span className="num text-sm text-muted">เริ่ม {formatTHB(g.from)}</span>}
              {deals?.get(g.id) && <span className="text-xs font-medium text-green">ลดสูงสุด {deals.get(g.id)!.pct}%</span>}
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
