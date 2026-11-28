import { Fragment } from "react";
import { getCurrentProfile } from "@/lib/auth";
import { whenText } from "@/lib/notify-onsite";
import { formatTHB } from "@/lib/format";
import { ownedProviders, providerBookings, referrals, sharedHealth } from "@/lib/wellness-data";
import { ANSWER, KIND } from "@/lib/wellness";
import { providerAnswerReferral, providerCancel, providerClose } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "นัดของร้าน" };

type Health = Awaited<ReturnType<typeof sharedHealth>>;
function HealthBox({ h }: { h: Health }) {
  if (!h) return <p className="text-sm text-muted">ลูกค้ายังไม่ได้กรอกแบบประเมินสุขภาพ</p>;
  const rows = [
    ["อาการบาดเจ็บ", h.injuries.join(" · ")],
    ["โรคประจำตัว", h.conditions],
    ["ยาที่ใช้", h.medications],
    ["ผ่าตัด", h.surgeries],
    ["แพ้", h.allergy],
    ["ตั้งครรภ์", h.pregnant ? "ใช่" : null],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <details className="rounded-md bg-surface-2 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">ประวัติสุขภาพที่ลูกค้าแชร์</summary>
      {rows.length ? <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{rows.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd>{v}</dd></Fragment>)}</dl> : <p className="mt-1 text-muted">ไม่มีเรื่องที่ต้องระวัง</p>}
      <p className="mt-1.5 text-xs text-muted">ใช้เพื่อดูแลลูกค้าคนนี้เท่านั้น ห้ามคัดลอกหรือส่งต่อ (PDPA)</p>
    </details>
  );
}

/** the provider's desk: visits to close, coming visits, and clients trainers sent */
export default async function ProviderDesk({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = (await getCurrentProfile())!;
  const sp = await searchParams;
  const ps = await ownedProviders(me.id);
  const ids = ps.map((p) => p.id);
  const pName = new Map(ps.map((p) => [p.id, p]));
  const now = Date.now();
  const [rows, refs] = await Promise.all([providerBookings(ids, new Date(now - 14 * 86400_000).toISOString(), 150), referrals({ providers: ids })]);
  const booked = rows.filter((b) => b.status === "booked");
  const toClose = booked.filter((b) => Date.parse(b.starts_at) <= now + 30 * 60_000);
  const coming = booked.filter((b) => Date.parse(b.starts_at) > now + 30 * 60_000);
  const openRefs = refs.filter((r) => r.status === "sent");
  // the health answers, only for the bookings and referrals the client shared them with
  const shareIds = [...new Set([...booked.filter((b) => b.share_health).map((b) => b.client_id), ...openRefs.filter((r) => r.share_health).map((r) => r.client_id)])];
  const health = new Map(await Promise.all(shareIds.map(async (c) => [c, await sharedHealth(c)] as const)));
  const many = ps.length > 1;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="นัดของร้าน" description={ps.map((p) => `${p.name} (${KIND[p.kind].label})`).join(" · ")} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {ps.some((p) => p.status !== "active") && <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">ร้านยังไม่แสดงให้ลูกค้าเห็น ทีมงานฟิตเป้ากำลังตรวจข้อมูลและใบอนุญาต</p>}

      {openRefs.length > 0 && (
        <Panel>
          <PanelHeader title={`เทรนเนอร์ส่งลูกค้ามา (${openRefs.length})`} />
          <ul className="divide-y divide-line">
            {openRefs.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="font-medium">{r.client} <span className="text-sm font-normal text-muted">· จาก {r.trainer}{many ? ` · ${r.provider?.name}` : ""}</span></p>
                <p className="rounded-md bg-surface-2 px-3 py-2 text-[15px]">“{r.reason}”</p>
                {r.share_health && <HealthBox h={health.get(r.client_id) ?? null} />}
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-brand-ink">ตอบเทรนเนอร์ (หลังประเมินแล้ว)</summary>
                  <form action={providerAnswerReferral} className="mt-2 grid gap-2 sm:grid-cols-[200px_1fr]">
                    <input type="hidden" name="referral_id" value={r.id} />
                    <Select name="answer" defaultValue="limits" aria-label="ผล">{Object.entries(ANSWER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                    <Input name="until" type="date" aria-label="ถึงวันที่ (ถ้ามี)" />
                    <Textarea name="note" maxLength={1000} rows={2} placeholder="ข้อห้าม/สิ่งที่ต้องระวัง เช่น งดสควอทลึก 2 สัปดาห์ เน้นเสริมกล้ามเนื้อสะโพก" className="sm:col-span-2" />
                    <SubmitButton size="sm" className="sm:col-span-2 sm:justify-self-start">ส่งให้เทรนเนอร์</SubmitButton>
                    <p className="text-xs text-muted sm:col-span-2">ลูกค้าเห็นคำตอบนี้ด้วย ไม่ต้องใส่ผลวินิจฉัยละเอียด บอกแค่สิ่งที่เทรนเนอร์ต้องรู้</p>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title={`ถึงเวลาแล้ว รอปิดนัด (${toClose.length})`} />
        {toClose.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มี</p> : (
          <ul className="divide-y divide-line">
            {toClose.map((b) => (
              <li key={b.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="font-medium">{whenText(b.starts_at)} · {b.client} <span className="text-sm font-normal text-muted">· {b.service}{many ? ` · ${pName.get(b.provider_id)?.name}` : ""} · เก็บ {formatTHB(b.price_satang)}</span></p>
                {b.note && <p className="text-[15px] text-muted">ลูกค้าบอก: “{b.note}”</p>}
                {b.share_health && <HealthBox h={health.get(b.client_id) ?? null} />}
                <form action={providerClose} className="flex flex-col gap-2">
                  <input type="hidden" name="booking_id" value={b.id} />
                  <Textarea name="provider_note" maxLength={1000} rows={2} placeholder="คำแนะนำให้ลูกค้า (ลูกค้าเห็น) เช่น ยืดเหยียดน่อง วันละ 2 รอบ" aria-label="คำแนะนำให้ลูกค้า" />
                  <Textarea name="private_note" maxLength={2000} rows={2} placeholder="บันทึกของร้าน (เห็นเฉพาะร้าน)" aria-label="บันทึกของร้าน" />
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton name="outcome" value="done" size="sm">เสร็จแล้ว</SubmitButton>
                    <SubmitButton name="outcome" value="no_show" size="sm" variant="secondary">ลูกค้าไม่มา</SubmitButton>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title={`นัดที่จะถึง (${coming.length})`} />
        {coming.length === 0 ? <EmptyState title="ยังไม่มีนัด" body="ลูกค้าจองในแอปแล้วจะขึ้นที่นี่ และแจ้งเตือนในแอป/LINE" /> : (
          <ul className="divide-y divide-line">
            {coming.map((b) => (
              <li key={b.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{whenText(b.starts_at)} · {b.client}</p>
                  <p className="text-sm text-muted">{b.service} · {b.minutes} นาที · เก็บ {formatTHB(b.price_satang)}{many ? ` · ${pName.get(b.provider_id)?.name}` : ""}</p>
                  {b.note && <p className="mt-1 text-sm">“{b.note}”</p>}
                  {b.share_health && <div className="mt-1.5"><HealthBox h={health.get(b.client_id) ?? null} /></div>}
                </div>
                {b.share_health && <Badge tone="blue">แชร์สุขภาพ</Badge>}
                <form action={providerCancel}>
                  <input type="hidden" name="booking_id" value={b.id} />
                  <ConfirmButton message="ยกเลิกนัดนี้? ลูกค้าจะได้รับแจ้งทันที" className={buttonClass("ghost", "sm", "text-red")}>ยกเลิก</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
