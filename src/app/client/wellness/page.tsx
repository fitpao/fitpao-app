import Link from "next/link";
import { MapPin } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { whenText } from "@/lib/notify-onsite";
import { clientBookings, kindsOn, listedProviders, referrals } from "@/lib/wellness-data";
import { ANSWER, CANCEL_FREE_H, KIND, REF_STATUS, STATUS_TH, VENUE, type WKind } from "@/lib/wellness";
import { wellnessCancel, wellnessReferralConsent } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Wellness" };

/** เฟส 4 Wellness (README 6.46): providers to book, my bookings, and what my trainer suggested */
export default async function ClientWellnessPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; kind?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const kinds = await kindsOn();
  const [list, mine, refs] = await Promise.all([listedProviders(kinds), clientBookings(me.id), referrals({ client: me.id })]);
  const kind = kinds.includes(sp.kind as WKind) ? (sp.kind as WKind) : null;
  const shown = kind ? list.filter((p) => p.kind === kind) : list;
  const now = Date.now();
  const upcoming = mine.filter((b) => b.status === "booked" && Date.parse(b.starts_at) > now - 2 * 3600_000).reverse();
  const notes = mine.filter((b) => b.status === "done" && b.provider_note).slice(0, 5);
  const asked = refs.filter((r) => r.status === "asked");
  const answered = refs.filter((r) => r.status === "answered").slice(0, 3);

  if (!kinds.length && !mine.length && !refs.length) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Wellness" />
        <EmptyState title="ยังไม่เปิดให้บริการ" body="กายภาพ โภชนาการ นวด และโยคะ กำลังจะมาเร็ว ๆ นี้" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Wellness" description="ดูแลร่างกายนอกเวลาฝึก จองในแอป จ่ายที่ร้าน" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {asked.map((r) => (
        <Panel key={r.id} className="flex flex-col gap-3 border-brand p-4">
          <p className="font-medium">{r.trainer} แนะนำให้คุณพบ{r.provider ? `${KIND[r.provider.kind].who} ที่ ${r.provider.name}` : "ผู้เชี่ยวชาญ"}</p>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-[15px]">“{r.reason}”</p>
          <form action={wellnessReferralConsent} className="flex flex-col gap-3">
            <input type="hidden" name="referral_id" value={r.id} />
            {r.provider && KIND[r.provider.kind].health && (
              <label className="flex items-start gap-2 text-[15px]">
                <input type="checkbox" name="share_health" defaultChecked={r.share_health} className="mt-1 size-4" />
                <span>แชร์ประวัติสุขภาพจากแบบประเมิน (อาการบาดเจ็บ โรค ยา) ให้ผู้ให้บริการ<span className="block text-xs text-muted">ไม่แชร์ก็ส่งต่อได้ ผู้ให้บริการจะถามเองตอนพบ</span></span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <SubmitButton name="agree" value="1" size="sm">ยินยอม ส่งต่อ</SubmitButton>
              <SubmitButton name="agree" value="0" size="sm" variant="secondary">ยังไม่ต้องการ</SubmitButton>
            </div>
            <p className="text-xs text-muted">ยินยอมแล้ว ผู้ให้บริการเห็นชื่อคุณและเหตุผลข้างบน และตอบกลับให้เทรนเนอร์รู้ว่าฝึกต่อได้แค่ไหน</p>
          </form>
        </Panel>
      ))}

      {upcoming.length > 0 && (
        <Panel>
          <PanelHeader title="นัดของฉัน" />
          <ul className="divide-y divide-line">
            {upcoming.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{whenText(b.starts_at)}</p>
                  <p className="text-sm text-muted">{b.service} · {b.provider?.name}{b.provider?.address ? ` · ${b.provider.address}` : ""} · จ่ายที่ร้าน {formatTHB(b.price_satang)}</p>
                </div>
                {b.provider?.maps_url && <a href={b.provider.maps_url} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}><MapPin size={15} aria-hidden /> แผนที่</a>}
                <form action={wellnessCancel}>
                  <input type="hidden" name="booking_id" value={b.id} />
                  <ConfirmButton
                    message={Date.parse(b.starts_at) - now < CANCEL_FREE_H * 3600_000 ? `เหลือไม่ถึง ${CANCEL_FREE_H} ชม. ร้านอาจคิดค่ายกเลิกตามที่ตกลง ยกเลิกไหม?` : "ยกเลิกนัดนี้?"}
                    className={buttonClass("ghost", "sm", "text-red")}
                  >ยกเลิก</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {answered.map((r) => r.answer && (
        <Panel key={r.id} className="p-4">
          <p className="text-sm text-muted">{r.provider?.name} แจ้ง {r.trainer}</p>
          <p className="mt-0.5 font-medium">{ANSWER[r.answer]}{r.answer_until ? ` ถึง ${formatThaiDate(r.answer_until)}` : ""}</p>
          {r.answer_note && <p className="mt-1 text-[15px]">{r.answer_note}</p>}
        </Panel>
      ))}

      {kinds.length > 0 && (
        <>
          <nav aria-label="ประเภท" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Link href="/client/wellness" className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ${!kind ? "bg-brand-fill text-on-brand" : "bg-surface-2"}`}>ทั้งหมด</Link>
            {kinds.map((k) => <Link key={k} href={`/client/wellness?kind=${k}`} className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ${kind === k ? "bg-brand-fill text-on-brand" : "bg-surface-2"}`}>{KIND[k].label}</Link>)}
          </nav>
          {kind && <p className="-mt-2 text-sm text-muted">{KIND[kind].blurb}</p>}
          {shown.length === 0 ? <EmptyState title="ยังไม่มีผู้ให้บริการในหมวดนี้" body="กำลังเพิ่มร้านที่ผ่านการตรวจใบอนุญาต" /> : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {shown.map((p) => (
                <li key={p.id}>
                  <Link href={`/client/wellness/${p.id}`} className="flex h-full flex-col gap-1 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 hover:border-brand">
                    <span className="text-xs font-medium text-brand-ink">{KIND[p.kind].label}</span>
                    <span className="font-semibold">{p.name}</span>
                    {p.headline && <span className="text-sm text-muted">{p.headline}</span>}
                    <span className="mt-auto flex flex-wrap items-center gap-x-2 pt-2 text-sm">
                      <span className="num font-medium">เริ่ม {formatTHB(p.from)}</span>
                      <span className="text-muted">· {p.venues.map((v) => VENUE[v]).join(" / ")}{p.area ? ` · ${p.area}` : ""}</span>
                      {KIND[p.kind].licenceRequired && <Badge tone="green">ตรวจใบอนุญาตแล้ว</Badge>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {notes.length > 0 && (
        <Panel>
          <PanelHeader title="คำแนะนำหลังรับบริการ" />
          <ul className="divide-y divide-line">
            {notes.map((b) => (
              <li key={b.id} className="px-4 py-3">
                <p className="text-sm text-muted">{formatThaiDate(b.starts_at.slice(0, 10))} · {b.provider?.name} · {b.service}</p>
                <p className="mt-0.5 whitespace-pre-line text-[15px]">{b.provider_note}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {mine.some((b) => b.status !== "booked") && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">ประวัติการนัด</summary>
          <ul className="mt-2 divide-y divide-line rounded-[16px] border border-line">
            {mine.filter((b) => b.status !== "booked").map((b) => (
              <li key={b.id} className="flex flex-wrap gap-x-3 px-3 py-2"><span className="text-muted">{formatThaiDate(b.starts_at.slice(0, 10))}</span><span className="flex-1">{b.provider?.name} · {b.service}</span><span>{STATUS_TH[b.status]}</span></li>
            ))}
          </ul>
        </details>
      )}
      {refs.some((r) => r.status === "declined" || r.status === "sent") && (
        <p className="text-xs text-muted">{refs.filter((r) => r.status === "sent" || r.status === "declined").map((r) => `${r.provider?.name ?? ""}: ${REF_STATUS[r.status]}`).join(" · ")}</p>
      )}
    </div>
  );
}
