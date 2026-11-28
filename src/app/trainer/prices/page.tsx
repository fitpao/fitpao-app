import { Car, Hourglass } from "lucide-react";
import { Icon3D } from "@/components/brand";
import { AdminNotice } from "@/components/admin/notice";
import { saveTravelFee } from "@/actions/onsite";
import { Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { tiersFor } from "@/lib/features";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { mayOwnPrice } from "@/lib/pricing";
import { loadRank, RANKS } from "@/lib/rank";
import { onsiteProfile, planPricesOf } from "@/lib/onsite-data";
import { coachPrices } from "@/lib/coach-prices-data";
import { formatTHB } from "@/lib/format";
import { formatDateTime } from "@/lib/dates";
import { dismissProfileDecision, withdrawProfileRequest } from "@/actions/coach";
import { PriceSheet } from "@/components/coach/price-sheet";
import { onlineRows, onsiteNow, onsiteRows } from "@/lib/price-sheet";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { Package } from "@/types/db";

export const metadata = { title: "ปรับราคา" };

type Ask = {
  id: string; kind: "price" | "online_price"; status: string; note: string | null; created_at: string; decided_at: string | null; seen_at: string | null;
  changes: { rate?: number; trial?: number; monthly?: number | null; plans?: Record<string, number>; fields?: string[]; prices?: { package_id: string; price: number }[]; reason: string; link?: string | null; files?: { name: string }[] };
};
const STATUS = { pending: ["yellow", "รออนุมัติ"], approved: ["green", "อนุมัติแล้ว"], rejected: ["red", "ไม่อนุมัติ"], withdrawn: ["neutral", "ยกเลิกแล้ว"] } as const;
const KIND = { price: "เทรนที่ยิม", online_price: "เทรนออนไลน์" } as const;

/**
 * ปรับราคา (README 6.37): every price the trainer has, in one table sorted by pack — online packages, packs by the
 * session at the gym and the monthly plans. Type new prices, send them with one reason and proof, see "รออนุมัติ";
 * once the admin approves, it's the one price the trainer's clients see. Never below the standard price (ราคากลาง).
 */
export default async function TrainerPricesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const db = createAdminClient();
  const sw = await getSwitches();
  const [pk, mine, asksRes, cfg, standing, p, plans] = await Promise.all([
    db.from("packages").select("*").eq("is_active", true).gt("price_satang", 0),
    coachPrices(db, me.id),
    db.from("coach_profile_requests").select("id, kind, changes, status, note, created_at, decided_at, seen_at").eq("trainer_id", me.id).in("kind", ["price", "online_price"]).order("created_at", { ascending: false }).limit(10),
    getPricing(),
    loadRank(db, me.id, "onsite"),
    sw.onsite ? onsiteProfile(me.id) : Promise.resolve(null),
    sw.onsite ? planPricesOf(me.id) : Promise.resolve(new Map()),
  ]);
  const tiers = tiersFor(sw);
  const pkgs = ((pk.data ?? []) as Package[]).filter((x) => tiers.includes(x.tier ?? "standard"));
  const asks = (asksRes.data ?? []) as Ask[];
  const waitOnline = asks.find((a) => a.kind === "online_price" && a.status === "pending");
  const waitOnsite = asks.find((a) => a.kind === "price" && a.status === "pending");
  const news = asks.filter((a) => (a.status === "approved" || a.status === "rejected") && !a.seen_at);
  const mayOwn = mayOwnPrice(cfg, standing.rank);
  const now = onsiteNow(cfg, standing.rank, p, plans.get(me.id) ?? new Map(), mayOwn);
  // what is waiting, row by row (an older request without a list of fields asked for its session prices)
  const pendOnsite: Record<string, number> = waitOnsite ? {
    ...Object.fromEntries((waitOnsite.changes.fields ?? ["rate", "trial"]).filter((k) => k === "rate" || k === "trial").map((k) => [k, Number(waitOnsite.changes[k as "rate" | "trial"])])),
    ...(waitOnsite.changes.plans ?? {}),
  } : {};
  const rows = [
    ...onlineRows(pkgs, mine, new Map((waitOnline?.changes.prices ?? []).map((x) => [x.package_id, x.price]))),
    ...(sw.onsite ? onsiteRows(cfg, standing.rank, now, mayOwn, mayOwn ? undefined : pendOnsite) : []),
  ];
  const waiting = rows.filter((r) => r.pending != null);

  const waitingCard = (a: Ask, label: string, n: number) => (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[14px] border border-yellow bg-yellow-soft px-4 py-3 text-[15px]">
      <Hourglass size={18} aria-hidden />
      <span className="min-w-0 flex-1"><b>รอแอดมินอนุมัติ: {label} {n} แพ็ก</b><span className="block text-xs text-ink/75">ส่งเมื่อ {formatDateTime(a.created_at)} · หลักฐาน {(a.changes.files ?? []).length} ไฟล์{a.changes.link ? " + ลิงก์" : ""} · ระหว่างนี้ลูกค้าจ่ายราคาเดิม</span></span>
      <form action={withdrawProfileRequest}><input type="hidden" name="kind" value={a.kind} /><button type="submit" className="text-sm font-medium text-red hover:underline">ยกเลิกคำขอ</button></form>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ปรับราคา" description="ทุกราคาของคุณอยู่ในตารางเดียว เรียงตามแพ็ก แก้ได้ทุกแพ็ก ทั้งออนไลน์ ที่ยิมแบบครั้ง และเหมารายเดือน" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {/* how it works, in three steps */}
      <section aria-label="ปรับราคายังไง" className="flex items-start gap-4 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
        <span className="icon-tile hidden size-14 shrink-0 place-items-center rounded-[18px] sm:grid"><Icon3D name="price" size={40} /></span>
        <ol className="grid min-w-0 flex-1 gap-2 text-[15px] sm:grid-cols-3">
          <li><b className="text-brand-ink">1. ใส่ราคาใหม่</b><span className="block text-sm text-muted">ใส่ราคา 1 ครั้ง หรือเหมา 1 เดือน แล้วแพ็กอื่นคำนวณให้ แก้เองได้ทุกช่อง ไม่ต่ำกว่าราคากลาง</span></li>
          <li><b className="text-brand-ink">2. ส่งให้แอดมิน</b><span className="block text-sm text-muted">แนบเหตุผลและหลักฐานครั้งเดียว แพ็กนั้นขึ้นว่า “รออนุมัติ”{mayOwn && sw.onsite ? ` (ระดับ ${RANKS[standing.rank].label} ราคาที่ยิมบันทึกได้ทันที)` : ""}</span></li>
          <li><b className="text-brand-ink">3. แอดมินอนุมัติ</b><span className="block text-sm text-muted">ลูกค้าที่เลือกคุณเห็นราคาใหม่ราคาเดียว แพ็กที่ขายไปแล้วราคาเดิม</span></li>
        </ol>
      </section>

      {news.map((a) => (
        <div key={a.id} role="status" className={`flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3 text-[15px] ${a.status === "approved" ? "bg-green-soft" : "bg-red-soft"}`}>
          <span className="min-w-0 flex-1">
            {a.status === "approved"
              ? `แอดมินอนุมัติราคา${KIND[a.kind]}แล้ว ลูกค้าที่เลือกคุณเห็นราคาใหม่แล้ว ที่ขายไปแล้วราคาเดิม`
              : `แอดมินยังไม่อนุมัติราคา${KIND[a.kind]} แก้ในตารางแล้วส่งใหม่ได้`}
            {a.note && <span className="block text-sm">เหตุผล: {a.note}</span>}
          </span>
          <form action={dismissProfileDecision}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value="price" /><button type="submit" className="text-sm font-medium text-brand-ink">รับทราบ</button></form>
        </div>
      ))}

      {waitOnline && waitingCard(waitOnline, "ออนไลน์", waiting.filter((r) => r.group === "online").length)}
      {waitOnsite && waitingCard(waitOnsite, "ที่ยิม", waiting.filter((r) => r.group !== "online").length)}

      {!me.approved_at && <p className="rounded-md bg-yellow-soft px-4 py-3 text-[15px]">ขอปรับราคาได้หลังแอดมินอนุมัติบัญชีเทรนเนอร์</p>}

      {rows.length ? <PriceSheet rows={rows} userId={me.id} canSend={!!me.approved_at} /> : <p className="text-[15px] text-muted">ยังไม่มีแพ็กเกจที่เปิดขาย</p>}

      {sw.onsite && p?.mobile_on && (
        <Panel id="travel">
          <PanelHeader title={<span className="inline-flex items-center gap-2"><Car size={18} aria-hidden /> ค่าเดินทาง (เทรนนอกสถานที่)</span>} />
          <form action={saveTravelFee} className="flex flex-wrap items-end gap-3 p-4">
            <Label hint={`0–${formatTHB(cfg.session.travelMax)} ต่อครั้ง ลูกค้าจ่ายเพิ่ม เป็นของคุณทั้งหมด ไม่หักค่าธรรมเนียม ไม่ต้องรออนุมัติ`}>
              ค่าเดินทางต่อครั้ง (บาท)
              <Input name="fee" type="number" inputMode="numeric" min={0} max={cfg.session.travelMax / 100} defaultValue={(p.mobile_fee_satang ?? 0) / 100} className="num w-40" />
            </Label>
            <SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton>
          </form>
        </Panel>
      )}

      {asks.length > 0 && (
        <Panel>
          <PanelHeader title="ประวัติคำขอปรับราคา" />
          <ul className="divide-y divide-line">
            {asks.map((a) => {
              const [tone, label] = STATUS[a.status as keyof typeof STATUS] ?? ["neutral", a.status];
              const n = a.kind === "online_price" ? (a.changes.prices ?? []).length : (a.changes.fields ?? ["rate"]).length;
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[15px]">
                  <span>{KIND[a.kind]} {n} แพ็ก</span>
                  <Badge tone={tone}>{label}</Badge>
                  {a.note && <span className="text-sm text-muted">· {a.note}</span>}
                  <span className="ml-auto text-xs text-muted">{formatDateTime(a.decided_at ?? a.created_at)}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}
