import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import { formatTHB } from "@/lib/format";
import { KIND_LABEL, type GymProductKind } from "@/lib/gym";
import { ScanBox } from "@/components/gyms/scan-box";
import { AdminNotice } from "@/components/admin/notice";
import { ScanLine } from "lucide-react";
import { Icon3D } from "@/components/brand";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "เคาน์เตอร์" };

interface Row { id: number; kind: GymProductKind; used_entry: boolean; created_at: string; buyer: { full_name: string } | { full_name: string }[] | null; order: { name: string } | { name: string }[] | null }
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
const time = (iso: string) => new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

export default async function GymCounterPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { gym } = await requireGymStaff();
  const sp = await searchParams;
  const db = createAdminClient();
  // since 00:00 Bangkok
  const since = new Date(Math.floor((Date.now() + 7 * 3600_000) / 86_400_000) * 86_400_000 - 7 * 3600_000).toISOString();
  const until = new Date(Date.parse(since) + 86_400_000).toISOString();
  const [ins, sales, sw, visits] = await Promise.all([
    db.from("gym_checkins").select("id, kind, used_entry, created_at, buyer:profiles!gym_checkins_buyer_id_fkey(full_name), order:gym_orders(name)").eq("gym_id", gym.id).gte("created_at", since).order("created_at", { ascending: false }).limit(100),
    db.from("gym_orders").select("price_satang").eq("gym_id", gym.id).eq("status", "paid").gte("paid_at", since),
    getSwitches(),
    // clients coming to train with an outside trainer today (their entry, if the gym charges one, was paid in the app)
    db.from("onsite_sessions").select("id, starts_at, status, client:profiles!onsite_sessions_client_id_fkey(full_name), trainer:profiles!onsite_sessions_trainer_id_fkey(full_name), pack:session_packs(venue_fee_satang)").eq("gym_id", gym.id).in("status", ["booked", "done"]).gte("starts_at", since).lt("starts_at", until).order("starts_at"),
  ]);
  const withTrainers = (visits.data ?? []) as { id: string; starts_at: string; status: string; client: Row["buyer"]; trainer: Row["buyer"]; pack: { venue_fee_satang: number } | { venue_fee_satang: number }[] | null }[];
  const rows = (ins.data ?? []) as Row[];
  const sold = (sales.data ?? []).reduce((a, r) => a + (r.price_satang as number), 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เคาน์เตอร์" description={`${gym.name} · สแกน QR ในแอปของลูกค้าหรือเทรนเนอร์ ระบบบอกทันทีว่าเข้าได้หรือไม่`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {(!gym.partner || !sw.gyms || gym.paused) && (
        <p className="rounded-[16px] bg-yellow-soft px-4 py-2.5 text-[15px]">
          {!gym.partner ? "ยิมนี้ยังไม่ได้เปิดขายในแอป ผู้ดูแลฟิตเป้าเปิดให้เมื่อพร้อม ตั้งรายการขายไว้ก่อนได้" : !sw.gyms ? "ฟิตเป้ายังไม่เปิดยิมพาร์ทเนอร์ให้ผู้ใช้เห็น ตั้งรายการขายไว้ก่อนได้" : "ปิดการขายชั่วคราวอยู่ บัตรที่ขายไปแล้วยังสแกนได้"}
        </p>
      )}
      {/* the counter's scan box on a purple card with lime scan corners (FitPao 6.62; same ScanBox and action) */}
      <section className="hero rounded-[22px] p-3 shadow-[var(--shadow-card)] md:p-4">
        <div className="flex items-center gap-3 px-1 pt-1 pb-3">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-[14px] border-2 border-lime/90 text-lime"><ScanLine size={26} /></span>
          <p className="font-display text-lg leading-tight font-semibold">สแกน QR เข้าใช้บริการ</p>
        </div>
        <div className="rounded-[16px] bg-surface p-3 text-ink md:p-4"><ScanBox /></div>
      </section>
      <div className="grid grid-cols-2 gap-3">
        <Panel className="flex items-center gap-2.5 p-3.5 md:gap-3 md:p-4"><span className="icon-tile grid size-10 shrink-0 rounded-[12px] md:size-12 md:rounded-[14px]" aria-hidden><Icon3D name="workout" size={48} /></span><span className="min-w-0"><span className="block text-[13px] whitespace-nowrap text-muted md:text-sm">เข้ายิมวันนี้</span><span className="num block text-2xl font-semibold">{rows.length} <span className="text-sm font-normal text-muted">คน</span></span></span></Panel>
        <Panel className="flex items-center gap-2.5 p-3.5 md:gap-3 md:p-4"><span className="icon-tile grid size-10 shrink-0 rounded-[12px] md:size-12 md:rounded-[14px]" aria-hidden><Icon3D name="wallet" size={48} /></span><span className="min-w-0"><span className="block text-[13px] whitespace-nowrap text-muted md:text-sm">ขายในแอปวันนี้</span><span className="num block truncate text-2xl font-semibold">{formatTHB(sold)}</span></span></Panel>
      </div>
      {withTrainers.length > 0 && (
        <Panel>
          <PanelHeader title="ลูกค้ามากับเทรนเนอร์วันนี้" />
          <ul className="divide-y divide-line">
            {withTrainers.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                <span className="num w-12 text-sm text-muted">{time(v.starts_at)}</span>
                <span className="min-w-0 flex-1"><span className="font-medium">{one(v.client)?.full_name || "ลูกค้า"}</span> <span className="text-sm text-muted">กับ {one(v.trainer)?.full_name || "เทรนเนอร์"}</span></span>
                {(one(v.pack)?.venue_fee_satang ?? 0) > 0 ? <Badge tone="green">จ่ายค่าเข้าในแอปแล้ว</Badge> : <Badge>ไม่มีค่าเข้า</Badge>}
                {v.status === "done" && <Badge tone="blue">เริ่มเทรนแล้ว</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel>
        <PanelHeader title="เช็คอินวันนี้" />
        {rows.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มี</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                <span className="num w-12 text-sm text-muted">{time(r.created_at)}</span>
                <span className="min-w-0 flex-1 font-medium">{one(r.buyer)?.full_name || "ผู้ใช้"}</span>
                <span className="text-sm text-muted">{one(r.order)?.name ?? KIND_LABEL[r.kind]}</span>
                {r.kind === "pt" && <Badge tone="blue">PT</Badge>}
                {r.kind === "trainer" && <Badge tone="yellow">เทรนเนอร์</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
