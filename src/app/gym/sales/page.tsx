import Link from "next/link";
import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { KIND_LABEL, net, type GymProductKind } from "@/lib/gym";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "ยอดขาย" };

interface Row { id: string; kind: GymProductKind; name: string; price_satang: number; fee_pct: number; status: string; paid_at: string; entries_total: number | null; entries_used: number; buyer: { full_name: string } | { full_name: string }[] | null }
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
const thisMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
const shift = (m: string, d: number) => {
  const [y, mo] = m.split("-").map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + d, 1));
  return t.toISOString().slice(0, 7);
};
const monthName = (m: string) => new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));

export default async function GymSalesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { gym } = await requireGymStaff();
  const sp = await searchParams;
  const m = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : thisMonth();
  const from = new Date(`${m}-01T00:00:00+07:00`).toISOString();
  const to = new Date(`${shift(m, 1)}-01T00:00:00+07:00`).toISOString();
  const { data } = await createAdminClient()
    .from("gym_orders")
    .select("id, kind, name, price_satang, fee_pct, status, paid_at, entries_total, entries_used, buyer:profiles!gym_orders_buyer_id_fkey(full_name)")
    .eq("gym_id", gym.id)
    .in("status", ["paid", "refunded"])
    .gte("paid_at", from)
    .lt("paid_at", to)
    .order("paid_at", { ascending: false })
    .limit(500);
  const rows = (data ?? []) as Row[];
  // entry fees from trainer sessions here, paid with the client's pack (less refunded sessions)
  const { data: packData } = await createAdminClient().from("session_packs").select("kind, sessions, refunded_sessions, venue_fee_satang, gym_fee_pct").eq("gym_id", gym.id).eq("status", "paid").gt("venue_fee_satang", 0).gte("paid_at", from).lt("paid_at", to);
  const entries = (packData ?? []).reduce((a, k) => { const part = (k.venue_fee_satang as number) * ((k.sessions as number) - (k.refunded_sessions as number)); return { gross: a.gross + part, net: a.net + net(part, Number(k.gym_fee_pct)), n: a.n + (k.kind === "monthly" ? 0 : (k.sessions as number) - (k.refunded_sessions as number)), months: a.months + (k.kind === "monthly" ? (k.sessions as number) - (k.refunded_sessions as number) : 0) }; }, { gross: 0, net: 0, n: 0, months: 0 });
  // outside trainers' day passes for sessions held here this month (README 6.39); none before that SQL is run
  const tRes = await createAdminClient().from("onsite_sessions").select("trainer_entry_satang, pack:session_packs(gym_fee_pct)").eq("gym_id", gym.id).gt("trainer_entry_satang", 0).in("status", ["done", "late_cancel", "no_show_client"]).gte("starts_at", from).lt("starts_at", to);
  const tEntries = (tRes.error ? [] : tRes.data ?? []).reduce((a, x) => { const fee = Number((one(x.pack) as { gym_fee_pct: number } | null)?.gym_fee_pct ?? 15); const v = Number(x.trainer_entry_satang); return { gross: a.gross + v, net: a.net + net(v, fee), n: a.n + 1 }; }, { gross: 0, net: 0, n: 0 });
  const paid = rows.filter((r) => r.status === "paid");
  const gross = paid.reduce((a, r) => a + r.price_satang, 0) + entries.gross + tEntries.gross;
  const mine = paid.reduce((a, r) => a + net(r.price_satang, Number(r.fee_pct)), 0) + entries.net + tEntries.net;
  const byKind = (Object.keys(KIND_LABEL) as GymProductKind[]).map((k) => ({ k, n: paid.filter((r) => r.kind === k).length, sum: paid.filter((r) => r.kind === k).reduce((a, r) => a + r.price_satang, 0) })).filter((x) => x.n);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ยอดขายในแอป" description={gym.name} />
      <nav className="flex items-center justify-between gap-2" aria-label="เลือกเดือน">
        <Link href={`/gym/sales?m=${shift(m, -1)}`} className="text-sm font-medium text-brand-ink">‹ เดือนก่อน</Link>
        <span className="font-semibold">{monthName(m)}</span>
        {m < thisMonth() ? <Link href={`/gym/sales?m=${shift(m, 1)}`} className="text-sm font-medium text-brand-ink">เดือนถัดไป ›</Link> : <span className="w-20" />}
      </nav>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Panel className="p-4"><p className="text-sm text-muted">ยอดขาย</p><p className="num text-2xl font-semibold">{formatTHB(gross)}</p><p className="text-xs text-muted">{paid.length} รายการ</p></Panel>
        <Panel className="p-4"><p className="text-sm text-muted">ค่าธรรมเนียมฟิตเป้า</p><p className="num text-2xl font-semibold">{formatTHB(gross - mine)}</p></Panel>
        <Panel className="p-4"><p className="text-sm text-muted">ยิมได้รับ</p><p className="num text-2xl font-semibold text-green">{formatTHB(mine)}</p></Panel>
      </div>
      {(byKind.length > 0 || entries.n > 0 || entries.months > 0 || tEntries.n > 0) && (
        <p className="num flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {byKind.map((x) => <span key={x.k}>{KIND_LABEL[x.k]} {x.n} รายการ · {formatTHB(x.sum)}</span>)}
          {(entries.n > 0 || entries.months > 0) && <span>บัตร 1 วันของลูกค้าที่มากับเทรนเนอร์ {[entries.n && `${entries.n} ครั้ง`, entries.months && `เหมา ${entries.months} เดือน`].filter(Boolean).join(" + ")} · {formatTHB(entries.gross)}</span>}
          {tEntries.n > 0 && <span>บัตร 1 วันของเทรนเนอร์ข้างนอก {tEntries.n} ครั้ง · {formatTHB(tEntries.gross)}</span>}
        </p>
      )}
      <Panel>
        <PanelHeader title="รายการ" />
        {rows.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">เดือนนี้ยังไม่มียอดขายในแอป</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                <span className="w-32 text-sm text-muted">{formatDateTime(r.paid_at)}</span>
                <span className="min-w-0 flex-1"><span className="font-medium">{one(r.buyer)?.full_name || "ผู้ใช้"}</span> <span className="text-sm text-muted">· {r.name}{r.entries_total && r.kind === "pt" ? ` (ใช้ ${r.entries_used}/${r.entries_total})` : ""}</span></span>
                <span className="num font-medium">{formatTHB(r.price_satang)}</span>
                {r.status === "refunded" && <Badge tone="red">คืนเงินแล้ว</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
