import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AUDIT_LABEL, requireAdmin } from "@/lib/admin";
import { formatDateTime, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { DOW } from "@/lib/onsite";
import { one } from "@/lib/one";
import { getSwitches } from "@/lib/switches";
import { adminBookings, providerFull } from "@/lib/wellness-data";
import { feeOf, feeTotal, KIND, KIND_VENUES, licenceOk, minText, STATUS_TH, VENUE, W_KINDS } from "@/lib/wellness";
import { adminWellnessBooking, adminWellnessHours, adminWellnessSave, adminWellnessService } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ผู้ให้บริการ Wellness" };

interface Change { id: number; action: string; detail: Record<string, unknown> | null; created_at: string; admin: { full_name: string } | { full_name: string }[] | null }

/** หลังบ้าน → Wellness → one provider: every field, the licence check, services, hours, bookings and the log */
export default async function AdminWellnessEdit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const full = await providerFull(id);
  if (!full) notFound();
  const { p, services, hours } = full;
  const [sw, bookings, history, ownerUser] = await Promise.all([
    getSwitches(),
    adminBookings(id),
    db.from("admin_audit").select("id, action, detail, created_at, admin:profiles!admin_audit_admin_id_fkey(full_name)").eq("target_type", "wellness").eq("target_id", id).order("created_at", { ascending: false }).limit(15).then((r) => (r.data ?? []) as Change[]),
    p.owner_id ? db.auth.admin.getUserById(p.owner_id).then((r) => r.data.user) : Promise.resolve(null),
  ]);
  const today = todayISO();
  const k = KIND[p.kind];
  const month = feeTotal(bookings.filter((b) => b.starts_at.slice(0, 7) === today.slice(0, 7)));
  // what still keeps this provider from the client's list
  const issues = [
    !sw[k.switchKey] && `สวิตช์ ${k.label} ยังปิด (เปิดที่หน้า Wellness)`,
    p.status !== "active" && (p.status === "draft" ? "ยังเป็นฉบับร่าง (เปลี่ยนสถานะเป็น “แสดง”)" : "ซ่อนอยู่"),
    !licenceOk(p, today) && (p.licence_verified_at ? "ใบอนุญาตหมดอายุ" : k.licenceRequired ? `ยังไม่ได้ตรวจ${k.licence}` : "ใส่เลขใบรับรองแล้วแต่ยังไม่ได้ตรวจ"),
    !services.some((s) => s.active) && "ยังไม่มีบริการที่เปิดจอง",
    !hours.length && "ยังไม่มีเวลาเปิด",
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/wellness" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> Wellness ทั้งหมด</Link>
      <PageHeader title={p.name} description={`${k.label}${p.area ? ` · ${p.area}` : ""}`} action={issues.length ? <Badge tone="yellow">ลูกค้ายังไม่เห็น</Badge> : <Badge tone="green">ลูกค้าเห็นและจองได้</Badge>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {issues.length > 0 && (
        <Panel className="p-4">
          <p className="font-medium">ก่อนลูกค้าจะเห็น</p>
          <ul className="mt-1 list-disc pl-5 text-[15px] text-muted">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </Panel>
      )}

      <Panel className="grid grid-cols-3 divide-x divide-line text-center">
        <div className="p-3"><p className="num text-xl font-semibold">{month.count}</p><p className="text-xs text-muted">นัดที่เสร็จเดือนนี้</p></div>
        <div className="p-3"><p className="num text-xl font-semibold">{formatTHB(month.sales)}</p><p className="text-xs text-muted">ยอดที่ลูกค้าจ่ายร้าน</p></div>
        <div className="p-3"><p className="num text-xl font-semibold text-green">{formatTHB(month.fee)}</p><p className="text-xs text-muted">ค่าธรรมเนียมเดือนนี้</p></div>
      </Panel>

      <Panel>
        <PanelHeader title="ข้อมูลผู้ให้บริการ" />
        <form action={adminWellnessSave} className="grid gap-4 p-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={p.id} />
          <Label>ประเภท
            <Select name="kind" defaultValue={p.kind}>{W_KINDS.map((x) => <option key={x} value={x}>{KIND[x].label}</option>)}</Select>
          </Label>
          <Label>ชื่อ<Input name="name" required maxLength={80} defaultValue={p.name} /></Label>
          <Label hint="บรรทัดเดียวใต้ชื่อ เช่น “เชี่ยวชาญเข่าและหลัง นักกีฬา”">คำโปรย<Input name="headline" maxLength={120} defaultValue={p.headline ?? ""} /></Label>
          <Label>ย่าน<Input name="area" maxLength={60} defaultValue={p.area ?? ""} placeholder="เช่น อารีย์" /></Label>
          <Label className="sm:col-span-2">รายละเอียด<Textarea name="about" maxLength={1000} defaultValue={p.about ?? ""} rows={4} /></Label>
          <Label>ที่อยู่<Input name="address" maxLength={200} defaultValue={p.address ?? ""} /></Label>
          <Label hint="ลิงก์ Google Maps (https://)">แผนที่<Input name="maps_url" type="url" defaultValue={p.maps_url ?? ""} /></Label>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">สถานที่ให้บริการ</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2">
              {(Object.keys(VENUE) as (keyof typeof VENUE)[]).map((v) => (
                <label key={v} className="flex items-center gap-2 text-[15px]">
                  <input type="checkbox" name="venues" value={v} defaultChecked={p.venues.includes(v)} className="size-4" />
                  {VENUE[v]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">{W_KINDS.map((x) => `${KIND[x].label}: ${KIND_VENUES[x].map((v) => VENUE[v]).join("/")}`).join(" · ")}</p>
          </fieldset>

          <fieldset className="grid gap-3 rounded-[14px] border border-line p-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">{k.licence}{k.licenceRequired ? "" : " (ไม่บังคับ)"}</legend>
            <Label>เลขที่<Input name="licence_no" maxLength={60} defaultValue={p.licence_no ?? ""} /></Label>
            <Label>หมดอายุ<Input name="licence_expires" type="date" defaultValue={p.licence_expires ?? ""} /></Label>
            <label className="flex items-start gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" name="licence_verified" defaultChecked={!!p.licence_verified_at} className="mt-1 size-4" />
              <span>ตรวจกับหน่วยงานแล้ว (สภากายภาพบำบัด / กรมสนับสนุนบริการสุขภาพ ฯลฯ) ว่าเลขนี้ถูกต้องและยังไม่หมดอายุ
                {p.licence_verified_at && <span className="block text-xs text-muted">ตรวจเมื่อ {formatDateTime(p.licence_verified_at)} · เปลี่ยนเลข วันหมดอายุ หรือประเภทแล้วจะบันทึกเวลาตรวจใหม่</span>}
              </span>
            </label>
          </fieldset>

          <Label hint="บัญชีที่สมัครฟิตเป้าไว้แล้ว ใช้เข้าหน้า /provider ดูนัดและปิดนัด เว้นว่าง = ทีมงานปิดนัดแทน">อีเมลบัญชีร้าน<Input name="owner_email" type="email" defaultValue={ownerUser?.email ?? ""} /></Label>
          <Label hint={`ตั้งต้น ${k.fee}% · ใช้กับนัดใหม่ นัดเดิมเก็บ % ตอนจอง`}>ค่าธรรมเนียม (%)<Input name="fee_pct" type="number" min={0} max={50} step={1} required defaultValue={p.fee_pct} /></Label>
          <Label>สถานะ
            <Select name="status" defaultValue={p.status}>
              <option value="draft">ร่าง (ลูกค้าไม่เห็น)</option>
              <option value="active">แสดง</option>
              <option value="hidden">ซ่อน</option>
            </Select>
          </Label>
          <div className="flex items-end sm:justify-end"><SubmitButton>บันทึก</SubmitButton></div>
        </form>
      </Panel>

      <Panel>
        <PanelHeader title={`บริการและราคา (${services.length})`} />
        <ul className="divide-y divide-line">
          {services.map((s) => (
            <li key={s.id} className="flex flex-wrap items-end gap-2 px-4 py-3">
              <form action={adminWellnessService} className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
                <input type="hidden" name="provider_id" value={p.id} />
                <input type="hidden" name="service_id" value={s.id} />
                <Input name="name" required maxLength={80} defaultValue={s.name} aria-label="ชื่อบริการ" className="min-w-40 flex-1" />
                <Input name="minutes" type="number" min={15} max={240} step={15} required defaultValue={s.minutes} aria-label="นาที" className="w-24" />
                <Input name="price" inputMode="decimal" required defaultValue={String(s.price_satang / 100)} aria-label="ราคา (บาท)" className="w-28" />
                <SubmitButton size="sm" variant="secondary">แก้</SubmitButton>
              </form>
              <form action={adminWellnessService}>
                <input type="hidden" name="provider_id" value={p.id} />
                <input type="hidden" name="service_id" value={s.id} />
                <input type="hidden" name="toggle" value="1" />
                <button type="submit" className={buttonClass("ghost", "sm", s.active ? "text-red" : "text-green")}>{s.active ? "ปิดจอง" : "เปิดจอง"}</button>
              </form>
              {!s.active && <Badge>ปิดจองอยู่</Badge>}
            </li>
          ))}
        </ul>
        <form action={adminWellnessService} className="flex flex-wrap items-end gap-2 border-t border-line p-4">
          <input type="hidden" name="provider_id" value={p.id} />
          <Label className="min-w-40 flex-1">บริการใหม่<Input name="name" required maxLength={80} placeholder="เช่น ประเมินและรักษา 60 นาที" /></Label>
          <Label>นาที<Input name="minutes" type="number" min={15} max={240} step={15} required defaultValue={60} className="w-24" /></Label>
          <Label>ราคา (บาท)<Input name="price" inputMode="decimal" required className="w-28" /></Label>
          <SubmitButton size="sm">เพิ่ม</SubmitButton>
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="เวลาเปิดรับนัด" />
        {hours.length === 0 ? <p className="px-4 py-3 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {hours.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                <span className="w-24 font-medium">{DOW[h.dow]}</span>
                <span className="num flex-1">{minText(h.start_min)}–{minText(h.end_min)}</span>
                <form action={adminWellnessHours}>
                  <input type="hidden" name="provider_id" value={p.id} />
                  <input type="hidden" name="delete_id" value={h.id} />
                  <button type="submit" className="text-sm font-medium text-red">ลบ</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={adminWellnessHours} className="flex flex-wrap items-end gap-2 border-t border-line p-4">
          <input type="hidden" name="provider_id" value={p.id} />
          <Label>วัน<Select name="dow" defaultValue="1" className="w-32">{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{DOW[d]}</option>)}</Select></Label>
          <Label>เปิด<Input name="start" type="time" step={1800} required defaultValue="09:00" className="w-32" /></Label>
          <Label>ปิด<Input name="end" type="time" step={1800} required defaultValue="18:00" className="w-32" /></Label>
          <SubmitButton size="sm">เพิ่มเวลา</SubmitButton>
          <p className="w-full text-xs text-muted">เปิดหลายช่วงในวันเดียวได้ (เช่น พักเที่ยง) ลูกค้าเลือกเวลาเริ่มทีละ 30 นาที จองล่วงหน้าอย่างน้อย 1 ชม. ไม่เกิน 21 วัน</p>
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="นัด" />
        {bookings.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีนัด</p> : (
          <ul className="divide-y divide-line">
            {bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                <span className="w-36 text-sm text-muted">{formatDateTime(b.starts_at)}</span>
                <span className="min-w-0 flex-1">{b.client} <span className="text-sm text-muted">· {b.service}{b.share_health ? " · แชร์สุขภาพ" : ""}</span></span>
                <span className="num text-sm">{formatTHB(b.price_satang)} · ค่าธรรมเนียม {formatTHB(feeOf(b))}</span>
                <Badge tone={b.status === "done" ? "green" : b.status === "booked" ? "blue" : b.status === "canceled" ? "neutral" : "red"}>{STATUS_TH[b.status]}</Badge>
                {b.status === "booked" && (
                  <span className="flex w-full flex-wrap gap-2">
                    {(["done", "no_show"] as const).map((to) => (
                      <form key={to} action={adminWellnessBooking}>
                        <input type="hidden" name="provider_id" value={p.id} />
                        <input type="hidden" name="booking_id" value={b.id} />
                        <input type="hidden" name="to" value={to} />
                        <button type="submit" className={buttonClass("secondary", "sm")}>{to === "done" ? "เสร็จแล้ว" : "ลูกค้าไม่มา"}</button>
                      </form>
                    ))}
                    <form action={adminWellnessBooking}>
                      <input type="hidden" name="provider_id" value={p.id} />
                      <input type="hidden" name="booking_id" value={b.id} />
                      <input type="hidden" name="to" value="canceled" />
                      <ConfirmButton message="ยกเลิกนัดนี้? ลูกค้าจะได้รับแจ้ง" className={buttonClass("ghost", "sm", "text-red")}>ยกเลิก</ConfirmButton>
                    </form>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ประวัติการแก้" />
        {history.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
                <span className="w-32 text-muted">{formatDateTime(h.created_at)}</span>
                <span className="font-medium">{AUDIT_LABEL[h.action] ?? h.action}</span>
                <span className="text-muted">{h.detail && typeof h.detail.name === "string" ? h.detail.name : ""}</span>
                <span className="ml-auto text-muted">โดย {one(h.admin)?.full_name ?? "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
