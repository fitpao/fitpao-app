import Link from "next/link";
import { MapPin, MapPinOff } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatTHB } from "@/lib/format";
import { getSwitches } from "@/lib/switches";
import { AdminNotice } from "@/components/admin/notice";
import { GymForm, type GymRow } from "@/components/admin/gym-form";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "ยิม" };

export default async function AdminGymsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; show?: string }> }) {
  // admins only: requireAdmin() redirects everyone else; gyms is read with the server key so hidden ones show too
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const [res, sw] = await Promise.all([db.from("gyms").select("*").order("status").order("name"), getSwitches()]);
  const missing = !!res.error;
  const all = (res.data ?? []) as GymRow[];
  const gyms = sp.show === "hidden" ? all.filter((g) => g.status === "hidden") : all.filter((g) => g.status === "active");
  const hidden = all.filter((g) => g.status === "hidden").length;
  const noPos = all.filter((g) => g.status === "active" && g.lat == null).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="ยิม"
        description={`รายชื่อยิมที่ใช้ในแอป ทั้งยิมพาร์ทเนอร์และยิมที่เทรนเนอร์ไปสอน ตำแหน่งใช้เช็คอินและเรียงยิมใกล้ตัว${sw.gyms ? "" : " · ยังไม่เปิดให้ผู้ใช้เห็น (สวิตช์ยิมพาร์ทเนอร์)"}`}
      />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {missing && <p role="alert" className="rounded-[16px] bg-yellow-soft px-4 py-2.5 text-[15px]">ยังไม่ได้รันไฟล์ SQL 20261116000000_phase2_foundation.sql ใน Supabase</p>}

      <Panel>
        <details open={!missing && all.length === 0}>
          <summary className="cursor-pointer px-4 py-3 font-semibold">+ เพิ่มยิม</summary>
          <div className="border-t border-line"><GymForm /></div>
        </details>
      </Panel>

      <Panel>
        <PanelHeader
          title={sp.show === "hidden" ? `ยิมที่ซ่อนไว้ (${gyms.length})` : `ยิมที่แสดงอยู่ (${gyms.length})`}
          action={
            sp.show === "hidden"
              ? <Link href="/admin/gyms" className="text-sm font-medium text-brand-ink">ดูยิมที่แสดงอยู่</Link>
              : hidden ? <Link href="/admin/gyms?show=hidden" className="text-sm font-medium text-brand-ink">ซ่อนไว้ {hidden}</Link> : null
          }
        />
        {noPos > 0 && sp.show !== "hidden" && <p className="border-b border-line bg-yellow-soft px-4 py-2 text-sm">{noPos} ยิมยังไม่มีพิกัด เช็คอินด้วยตำแหน่งมือถือที่ยิมเหล่านี้ไม่ได้จนกว่าจะใส่</p>}
        {gyms.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">{sp.show === "hidden" ? "ไม่มียิมที่ซ่อนไว้" : "ยังไม่มียิม กด “เพิ่มยิม” ด้านบน"}</p>
        ) : (
          <ul className="divide-y divide-line">
            {gyms.map((g) => (
              <li key={g.id}>
                <Link href={`/admin/gyms/${g.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2">
                  {g.lat != null ? <MapPin size={18} className="shrink-0 text-green" aria-label="มีพิกัด" /> : <MapPinOff size={18} className="shrink-0 text-muted" aria-label="ยังไม่มีพิกัด" />}
                  <span className="font-medium">{g.name}</span>
                  {g.area && <span className="text-sm text-muted">{g.area}</span>}
                  {g.status === "hidden" && <Badge tone="neutral">ซ่อน</Badge>}
                  <span className="num ml-auto text-sm text-muted">{[g.open_hours, g.counter_price_satang ? `หน้าเคาน์เตอร์ ${formatTHB(g.counter_price_satang)}` : null].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
