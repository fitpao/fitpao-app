import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, ShieldCheck } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { bangkok, DOW, hhmm } from "@/lib/onsite";
import { bookedTimes, kindsOn, providerFull } from "@/lib/wellness-data";
import { CANCEL_FREE_H, KIND, licenceOk, minText, openStarts, VENUE, WINDOW_DAYS } from "@/lib/wellness";
import { wellnessBook } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "จอง Wellness" };

/** one provider: what they do, the services, and the open times for the service picked (?s=) */
export default async function ClientWellnessProvider({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; ok?: string; error?: string }> }) {
  await requireRole("client");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [full, kinds] = await Promise.all([providerFull(id), kindsOn()]);
  if (!full || full.p.status !== "active" || !kinds.includes(full.p.kind) || !licenceOk(full.p, todayISO())) notFound();
  const { p, hours } = full;
  const services = full.services.filter((s) => s.active);
  const k = KIND[p.kind];
  const pick = services.find((s) => s.id === sp.s) ?? (services.length === 1 ? services[0] : null);
  const starts = pick ? openStarts(hours, pick.minutes, await bookedTimes(p.id), Date.now(), WINDOW_DAYS) : [];
  const byDay = new Map<string, number[]>();
  for (const t of starts) {
    const d = bangkok(t).date;
    byDay.set(d, [...(byDay.get(d) ?? []), t]);
  }

  return (
    <div className="flex flex-col gap-5">
      <Link href={`/client/wellness?kind=${p.kind}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> {k.label}</Link>
      <PageHeader title={p.name} description={p.headline ?? k.who} />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel className="flex flex-col gap-2 p-4 text-[15px]">
        {p.about && <p className="whitespace-pre-line">{p.about}</p>}
        <p className="text-muted">{p.venues.map((v) => VENUE[v]).join(" / ")}{p.address ? ` · ${p.address}` : ""}</p>
        <div className="flex flex-wrap items-center gap-2">
          {p.licence_no && <Badge tone="green"><ShieldCheck size={13} className="mr-1 inline" aria-hidden />{k.licence} {p.licence_no}</Badge>}
          {p.maps_url && <a href={p.maps_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink"><MapPin size={15} aria-hidden /> แผนที่</a>}
        </div>
        <p className="text-sm text-muted">เปิด: {[...new Set(hours.map((h) => h.dow))].map((d) => `${DOW[d]} ${hours.filter((h) => h.dow === d).map((h) => `${minText(h.start_min)}–${minText(h.end_min)}`).join(", ")}`).join(" · ")}</p>
      </Panel>

      <Panel>
        <PanelHeader title="เลือกบริการ" />
        <ul className="divide-y divide-line">
          {services.map((s) => (
            <li key={s.id}>
              <Link href={`/client/wellness/${p.id}?s=${s.id}#times`} aria-current={pick?.id === s.id ? "true" : undefined} className={`flex items-center gap-3 px-4 py-3 ${pick?.id === s.id ? "bg-brand-soft" : "hover:bg-surface-2"}`}>
                <span className="min-w-0 flex-1 font-medium">{s.name}</span>
                <span className="text-sm text-muted">{s.minutes} นาที</span>
                <span className="num font-semibold">{formatTHB(s.price_satang)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>

      {pick && (
        <Panel id="times">
          <PanelHeader title={`เลือกเวลา · ${pick.name}`} />
          {starts.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีเวลาว่างใน {WINDOW_DAYS} วันข้างหน้า</p> : (
            <form action={wellnessBook} className="flex flex-col gap-4 p-4">
              <input type="hidden" name="service_id" value={pick.id} />
              <input type="hidden" name="provider_id" value={p.id} />
              {[...byDay].map(([d, ts]) => (
                <fieldset key={d}>
                  <legend className="mb-1.5 text-sm font-medium">{formatThaiDate(d)}</legend>
                  <div className="flex flex-wrap gap-2">
                    {ts.map((t) => (
                      <label key={t} className="cursor-pointer">
                        <input type="radio" name="start" value={t} required className="peer sr-only" />
                        <span className="num inline-block rounded-full border border-line px-3 py-1.5 text-sm peer-checked:border-brand peer-checked:bg-brand peer-checked:text-on-accent peer-focus-visible:ring-2 peer-focus-visible:ring-brand/40">{hhmm(bangkok(t).minute)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <label className="flex flex-col gap-1.5 text-sm font-medium">บอกผู้ให้บริการ (ไม่บังคับ)
                <Textarea name="note" maxLength={500} rows={2} placeholder="เช่น ปวดเข่าขวาตอนสควอท 2 สัปดาห์" />
              </label>
              {k.health && (
                <label className="flex items-start gap-2 text-[15px]">
                  <input type="checkbox" name="share_health" className="mt-1 size-4" />
                  <span>แชร์ประวัติสุขภาพจากแบบประเมินให้นัดนี้ (อาการบาดเจ็บ โรค ยา)<span className="block text-xs text-muted">ผู้ให้บริการเห็นเฉพาะนัดนี้ ไม่แชร์ก็จองได้</span></span>
                </label>
              )}
              <p className="text-sm text-muted">จ่ายที่ร้าน {formatTHB(pick.price_satang)} · ยกเลิกฟรีก่อน {CANCEL_FREE_H} ชม.</p>
              <SubmitButton size="lg" pendingText="กำลังจอง…">จองนัด</SubmitButton>
            </form>
          )}
        </Panel>
      )}
    </div>
  );
}
