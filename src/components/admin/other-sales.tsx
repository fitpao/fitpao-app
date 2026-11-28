import Link from "next/link";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { KIND_LABEL, type GymProductKind } from "@/lib/gym";
import { AD_STATUS } from "@/lib/promo";
import type { createAdminClient } from "@/lib/supabase/admin";
import { Badge, Panel } from "@/components/ui/misc";

type Db = ReturnType<typeof createAdminClient>;
const ST: Record<string, { label: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
  paid: { label: "สำเร็จ", tone: "green" }, pending: { label: "รอชำระ", tone: "yellow" }, failed: { label: "ไม่สำเร็จ", tone: "red" }, refunded: { label: "คืนเงินแล้ว", tone: "neutral" }, canceled: { label: "ยกเลิก", tone: "neutral" },
};
const when = (iso: unknown) => (typeof iso === "string" && !Number.isNaN(Date.parse(iso)) ? formatDateTime(iso) : "-");
const name = (v: unknown, k = "full_name") => (one(v as Record<string, string> | Record<string, string>[] | null)?.[k] as string | undefined) ?? "-";

/** sales outside online coaching: session packs, gym orders, ads (refunds are recorded where each is managed) */
export async function OtherSales({ db, ch, status }: { db: Db; ch: "packs" | "gym" | "ads"; status: string | null }) {
  if (ch === "packs") {
    let q = db.from("session_packs").select("id, created_at, paid_at, status, kind, sessions, refunded_sessions, total_satang, list_satang, discount_pct, voucher_off_satang, mode, client:profiles!session_packs_client_id_fkey(id, full_name), trainer:profiles!session_packs_trainer_id_fkey(id, full_name), gym:gyms(name)").order("created_at", { ascending: false }).limit(100);
    if (status) q = q.eq("status", status === "succeeded" ? "paid" : status);
    const { data } = await q;
    return (
      <Table head={["วันที่", "ลูกค้า", "เทรนเนอร์", "แพ็ก", "ยอด", "สถานะ"]} note={<>คืนครั้งที่ไม่ได้ใช้และขยายวันที่ <Link href="/admin/onsite" className="font-medium text-brand-ink">เทรนเนอร์ที่ยิม</Link></>}
        rows={(data ?? []).map((k) => [when(k.created_at), name(k.client), name(k.trainer),
          `${k.kind === "monthly" ? `เหมา ${k.sessions} เดือน` : `${k.sessions} ครั้ง`} · ${k.mode === "mobile" ? "นอกยิม" : name(k.gym, "name")}${k.refunded_sessions ? ` · คืน ${k.refunded_sessions}` : ""}${k.discount_pct ? ` · แคมเปญ ${k.discount_pct}%` : ""}${k.voucher_off_satang ? ` · โค้ด ${formatTHB(k.voucher_off_satang as number)}` : ""}`,
          formatTHB(k.total_satang as number), <Badge key="s" tone={ST[k.status as string]?.tone ?? "neutral"}>{ST[k.status as string]?.label ?? k.status}</Badge>])} />
    );
  }
  if (ch === "gym") {
    let q = db.from("gym_orders").select("id, gym_id, created_at, status, kind, name, price_satang, discount_pct, voucher_off_satang, buyer:profiles!gym_orders_buyer_id_fkey(id, full_name), gym:gyms(name)").order("created_at", { ascending: false }).limit(100);
    if (status) q = q.eq("status", status === "succeeded" ? "paid" : status);
    const { data } = await q;
    return (
      <Table head={["วันที่", "ผู้ซื้อ", "ยิม", "รายการ", "ยอด", "สถานะ"]} note={<>บันทึกคืนเงินที่หน้ายิมแต่ละแห่ง (<Link href="/admin/gyms" className="font-medium text-brand-ink">ยิม</Link>)</>}
        rows={(data ?? []).map((o) => [when(o.created_at), name(o.buyer), <Link key="g" href={`/admin/gyms/${o.gym_id}`} className="hover:underline">{name(o.gym, "name")}</Link>,
          `${KIND_LABEL[o.kind as GymProductKind] ?? o.kind} · ${o.name}${o.discount_pct ? ` · แคมเปญ ${o.discount_pct}%` : ""}${o.voucher_off_satang ? ` · โค้ด ${formatTHB(o.voucher_off_satang as number)}` : ""}`,
          formatTHB(o.price_satang as number), <Badge key="s" tone={ST[o.status as string]?.tone ?? "neutral"}>{ST[o.status as string]?.label ?? o.status}</Badge>])} />
    );
  }
  let q = db.from("ads").select("id, created_at, paid_at, status, headline, amount_satang, gym:gyms(name), trainer:profiles!ads_trainer_id_fkey(full_name)").order("created_at", { ascending: false }).limit(100);
  if (status === "succeeded") q = q.not("paid_at", "is", null);
  const { data } = await q;
  return (
    <Table head={["วันที่", "เจ้าของ", "โฆษณา", "ยอด", "จ่ายเมื่อ", "สถานะ"]} note={<>ตรวจ อนุมัติ และหยุดโฆษณาที่ <Link href="/admin/promo?tab=ads" className="font-medium text-brand-ink">ดีลและโฆษณา</Link></>}
      rows={(data ?? []).map((a) => [when(a.created_at), name(a.gym, "name") !== "-" ? name(a.gym, "name") : name(a.trainer), a.headline as string, formatTHB(a.amount_satang as number),
        when(a.paid_at), <Badge key="s" tone={AD_STATUS[a.status as string]?.tone === "blue" ? "yellow" : AD_STATUS[a.status as string]?.tone ?? "neutral"}>{AD_STATUS[a.status as string]?.label ?? a.status}</Badge>])} />
  );
}

function Table({ head, rows, note }: { head: string[]; rows: React.ReactNode[][]; note: React.ReactNode }) {
  return (
    <Panel>
      {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีรายการ</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[48rem] text-[15px]">
            <thead><tr className="border-b border-line text-left text-xs text-muted">{head.map((h) => <th key={h} className="px-3 py-2.5 font-normal first:pl-4">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-3 py-2.5 first:pl-4 ${j === 4 ? "num" : ""} ${j === 0 ? "text-sm whitespace-nowrap text-muted" : ""}`}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="border-t border-line px-4 py-2 text-xs text-muted">{note}</p>
    </Panel>
  );
}
