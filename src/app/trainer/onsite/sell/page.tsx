import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { packLabel } from "@/lib/onsite";
import { getPricing } from "@/lib/pricing-data";
import { loadRank, RANKS } from "@/lib/rank";
import { activeGyms, onsiteProfile, readiness, trainerSlots } from "@/lib/onsite-data";
import { loadOffer, quoteOffer } from "@/lib/payments/onsite-packs";
import { closeOffer, createOffer } from "@/actions/onsite";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { QrSvg } from "@/components/onsite/qr";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ขายแพ็กเทรนที่ยิม" };

export default async function OnsiteSellPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; offer?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const sp = await searchParams;
  const db = createAdminClient();
  const [p, slots, gyms, offersRes, relsRes, cfg] = await Promise.all([
    onsiteProfile(me.id), trainerSlots(me.id), activeGyms(),
    db.from("session_offers").select("id, gym_id, kind, sessions, client_id, note, expires_at, closed_at, created_at").eq("trainer_id", me.id).is("closed_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(20),
    db.from("coaching_relationships").select("client:profiles!coaching_relationships_client_id_fkey(id, full_name)").eq("trainer_id", me.id).eq("status", "active"),
    getPricing(),
  ]);
  // what this rank may sell (README 6.35): the biggest pack and the longest monthly plan
  const rank = (await loadRank(db, me.id, "onsite")).rank;
  const allSizes = cfg.session.packs.map((p) => p.sessions);
  const sizes = allSizes.filter((n) => n <= cfg.session.maxPack[rank]);
  const monthly = cfg.monthly.on ? cfg.monthly.plans.filter((m) => m.months <= cfg.monthly.maxMonths[rank]) : [];
  const limited = sizes.length < allSizes.length || (cfg.monthly.on && monthly.length < cfg.monthly.plans.length);
  const { ready } = readiness(p, slots);
  const myGyms = gyms.filter((g) => slots.some((s) => s.gym_id === g.id));
  const clients = (relsRes.data ?? []).map((r) => (Array.isArray(r.client) ? r.client[0] : r.client) as { id: string; full_name: string } | null).filter((c): c is { id: string; full_name: string } => !!c);
  const fresh = sp.offer ? await loadOffer(sp.offer) : null;
  // what a new client would pay for the offer just made (a returning client may have used their trial)
  const freshQuote = fresh && fresh.trainer.id === me.id ? await quoteOffer(fresh, "00000000-0000-0000-0000-000000000000") : null;
  const freshError = freshQuote && "error" in freshQuote ? freshQuote.error : null;
  const fq = freshQuote && !("error" in freshQuote) ? freshQuote : null;
  const link = (id: string) => `${siteUrl().replace(/\/$/, "")}/onsite/o/${id}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ขายแพ็ก" description="สร้างลิงก์แพ็ก ส่งทาง LINE หรือให้ลูกค้าสแกน QR ลูกค้าจ่ายในแอปแล้วนัดได้เลย ราคาคิดจากระดับและราคาของคุณ ณ ตอนที่ลูกค้าจ่าย" />
      <OnsiteTabs here="/trainer/onsite/sell" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {fresh && fresh.trainer.id === me.id && (
        <Panel className="flex flex-col items-center gap-3 p-5 text-center sm:flex-row sm:text-left">
          <QrSvg text={link(fresh.id)} label="QR ลิงก์แพ็ก" className="size-48" />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold">ลิงก์{packLabel(fresh)} · {fresh.gym?.name ?? "นอกยิม"}</p>
            {fq && <p className="num text-[15px]">ลูกค้าใหม่จ่าย {formatTHB(fq.total)}{fq.venue ? ` (รวมค่าเข้ายิม ${formatTHB(fq.venue)})` : ""}{fq.travel ? ` (รวมค่าเดินทาง ${formatTHB(fq.travel)})` : ""}{fq.kind === "trial" ? " · ราคาทดลอง" : ""}{fq.kind === "monthly" ? ` · ตกเดือนละ ${formatTHB(fq.perSession)}` : ""}</p>}
            {freshError && <p className="text-[15px] text-red">{freshError}</p>}
            <p className="mt-2 rounded-md bg-surface-2 px-3 py-2 text-sm break-all">{link(fresh.id)}</p>
            <p className="mt-1 text-xs text-muted">ใช้ได้ 7 วัน {fresh.client_id ? "เฉพาะลูกค้าที่เลือก" : "คนแรกที่จ่าย"}</p>
          </div>
        </Panel>
      )}

      {!ready ? (
        <Panel className="p-4 text-[15px]">ยืนยันตัวตนและตั้งยิม/เวลาสอนให้ครบก่อน จึงขายแพ็กได้</Panel>
      ) : (
        <Panel>
          <PanelHeader title="สร้างลิงก์แพ็กใหม่" />
          <form action={createOffer} className="flex flex-col gap-3 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label>ที่ไหน<Select name="gym_id" required>{myGyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}{p?.mobile_on && slots.some((s) => s.gym_id === null) && <option value="mobile">นอกยิม (สถานที่ของลูกค้า)</option>}</Select></Label>
              <Label hint={monthly.length ? "เหมาเดือน: เทรนได้ทุกวัน วันละ 1 ครั้ง เฉพาะที่ยิม" : undefined}>
                แพ็ก
                <Select name="sessions" defaultValue="10">
                  <optgroup label="เป็นครั้ง">{sizes.map((n) => <option key={n} value={n}>{n === 1 ? "1 ครั้ง (ทดลองครั้งแรก)" : `${n} ครั้ง`}</option>)}</optgroup>
                  {monthly.length > 0 && <optgroup label="เหมารายเดือน (ที่ยิม)">{monthly.map((m) => <option key={m.months} value={`m${m.months}`}>เหมา {m.months} เดือน{m.off ? ` (ลด ${m.off}%)` : ""}</option>)}</optgroup>}
                </Select>
              </Label>
              <Label hint="ไม่เลือก = ใครมีลิงก์ก็ซื้อได้ (คนแรก)">สำหรับลูกค้า<Select name="client_id" defaultValue=""><option value="">ลูกค้าใหม่ / ใครก็ได้</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}</Select></Label>
            </div>
            {limited && <p className="text-sm text-muted">ระดับ {RANKS[rank].label} ขายได้ถึง {cfg.session.maxPack[rank]} ครั้ง{cfg.monthly.on ? ` และเหมาได้ถึง ${cfg.monthly.maxMonths[rank]} เดือน` : ""} เลื่อนระดับแล้วขายแพ็กใหญ่ขึ้นได้</p>}
            <Label hint="ไม่ใส่ก็ได้">ข้อความถึงลูกค้า<Input name="note" maxLength={200} placeholder="เช่น โปรแกรมลดไขมัน 8 สัปดาห์" /></Label>
            <div><SubmitButton size="sm">สร้างลิงก์</SubmitButton></div>
          </form>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="ลิงก์ที่ยังเปิดอยู่" />
        {(offersRes.data ?? []).length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มี</p>
        ) : (
          <ul className="divide-y divide-line">
            {(offersRes.data ?? []).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-[15px]">
                <span className="font-medium">{packLabel(o)}</span>
                <span className="text-sm text-muted">{o.gym_id ? gyms.find((g) => g.id === o.gym_id)?.name : "นอกยิม"} · หมด {formatDateTime(o.expires_at)}</span>
                {o.client_id && <Badge>{clients.find((c) => c.id === o.client_id)?.full_name ?? "ลูกค้าที่เลือก"}</Badge>}
                <a href={`/trainer/onsite/sell?offer=${o.id}`} className="ml-auto text-sm font-medium text-brand-ink">QR / ลิงก์</a>
                <form action={closeOffer}><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton message="ปิดลิงก์นี้?" className="text-sm font-medium text-red">ปิด</ConfirmButton></form>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
