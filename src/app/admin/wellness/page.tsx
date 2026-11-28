import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatTHB } from "@/lib/format";
import { todayISO } from "@/lib/dates";
import { getSwitches } from "@/lib/switches";
import { adminProviders } from "@/lib/wellness-data";
import { KIND, licenceOk, W_KINDS, type WKind } from "@/lib/wellness";
import { adminSetSwitch } from "@/actions/switches";
import { adminWellnessCreate } from "@/actions/wellness";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "Wellness" };

/**
 * หลังบ้าน → Wellness (เฟส 4, README 6.46): one switch per kind, the providers, and what to bill this month.
 * Admins only (requireAdmin); everything is read and written with the server key after that check.
 */
export default async function AdminWellnessPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; kind?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [{ rows, missing }, sw] = await Promise.all([adminProviders(), getSwitches()]);
  const today = todayISO();
  const shown = W_KINDS.includes(sp.kind as WKind) ? rows.filter((p) => p.kind === sp.kind) : rows;
  const month = rows.reduce((t, p) => ({ count: t.count + p.month.count, sales: t.sales + p.month.sales, fee: t.fee + p.month.fee }), { count: 0, sales: 0, fee: 0 });

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Wellness" description="กายภาพ โภชนาการ นวด โยคะ/พิลาทิส · ลูกค้าจองในแอป จ่ายที่ร้าน ฟิตเป้าเก็บค่าธรรมเนียมตามนัดที่เสร็จ วางบิลสิ้นเดือน" action={<Link href="/admin/wellness/billing" className={buttonClass("secondary", "sm")}>วางบิลรายเดือน</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {missing && <p role="alert" className="rounded-[14px] bg-yellow-soft px-4 py-2.5 text-[15px]">ยังไม่ได้รันไฟล์ SQL 20261210000000_wellness.sql ใน Supabase</p>}

      <Panel>
        <PanelHeader title="เปิด/ปิดให้ลูกค้าเห็น (แยกตามประเภท)" />
        <ul className="grid gap-px bg-line sm:grid-cols-2">
          {W_KINDS.map((k) => {
            const on = sw[KIND[k].switchKey];
            const ready = rows.filter((p) => p.kind === k && p.status === "active" && licenceOk(p, today)).length;
            return (
              <li key={k} className="flex items-center gap-3 bg-surface px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{KIND[k].label}</p>
                  <p className="text-sm text-muted">{ready} ร้านพร้อมแสดง · ค่าธรรมเนียมตั้งต้น {KIND[k].fee}%</p>
                </div>
                <form action={adminSetSwitch}>
                  <input type="hidden" name="key" value={KIND[k].switchKey} />
                  <input type="hidden" name="enabled" value={on ? "off" : "on"} />
                  <input type="hidden" name="back" value="/admin/wellness" />
                  <button
                    type="submit"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${KIND[k].label}: ${on ? "เปิดอยู่ กดเพื่อปิด" : "ปิดอยู่ กดเพื่อเปิด"}`}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-green" : "bg-line"}`}
                  >
                    <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                </form>
                <span className={`w-10 text-sm font-semibold ${on ? "text-green" : "text-muted"}`}>{on ? "เปิด" : "ปิด"}</span>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">ปิดแล้วลูกค้าไม่เห็นประเภทนั้นและจองใหม่ไม่ได้ นัดที่จองไว้แล้วยังอยู่ ร้านยังปิดนัดได้</p>
      </Panel>

      <Panel className="grid grid-cols-3 divide-x divide-line text-center">
        <div className="p-3"><p className="num text-xl font-semibold">{month.count}</p><p className="text-xs text-muted">นัดที่เสร็จเดือนนี้</p></div>
        <div className="p-3"><p className="num text-xl font-semibold">{formatTHB(month.sales)}</p><p className="text-xs text-muted">ยอดที่ลูกค้าจ่ายร้าน</p></div>
        <div className="p-3"><p className="num text-xl font-semibold text-green">{formatTHB(month.fee)}</p><p className="text-xs text-muted">ค่าธรรมเนียมที่ต้องวางบิล</p></div>
      </Panel>

      <Panel>
        <details open={!missing && rows.length === 0}>
          <summary className="cursor-pointer px-4 py-3 font-semibold">+ เพิ่มผู้ให้บริการ</summary>
          <form action={adminWellnessCreate} className="grid gap-3 border-t border-line p-4 sm:grid-cols-[180px_1fr_auto] sm:items-end">
            <Label>ประเภท
              <Select name="kind" defaultValue={W_KINDS.includes(sp.kind as WKind) ? sp.kind : "physio"}>
                {W_KINDS.map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}
              </Select>
            </Label>
            <Label>ชื่อร้าน / คลินิก / ผู้ให้บริการ<Input name="name" required maxLength={80} placeholder="เช่น ฟิซิโอพลัส คลินิก" /></Label>
            <SubmitButton>เพิ่ม</SubmitButton>
            <p className="text-xs text-muted sm:col-span-3">เริ่มเป็นฉบับร่าง (ลูกค้ายังไม่เห็น) แล้วกรอกข้อมูล ใบอนุญาต บริการ และเวลาเปิดต่อในหน้าถัดไป</p>
          </form>
        </details>
      </Panel>

      <Panel>
        <PanelHeader
          title={`ผู้ให้บริการ (${shown.length})`}
          action={
            <span className="flex flex-wrap gap-2 text-sm">
              <Link href="/admin/wellness" className={!sp.kind ? "font-semibold text-brand-ink" : "text-muted"}>ทั้งหมด</Link>
              {W_KINDS.map((k) => <Link key={k} href={`/admin/wellness?kind=${k}`} className={sp.kind === k ? "font-semibold text-brand-ink" : "text-muted"}>{KIND[k].label}</Link>)}
            </span>
          }
        />
        {shown.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มี กด “เพิ่มผู้ให้บริการ” ด้านบน</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/wellness/${p.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-sm text-muted">{KIND[p.kind].label}{p.area ? ` · ${p.area}` : ""}</span>
                  {p.status === "active" ? <Badge tone="green">แสดง</Badge> : p.status === "draft" ? <Badge tone="yellow">ร่าง</Badge> : <Badge>ซ่อน</Badge>}
                  {!licenceOk(p, today) && <Badge tone="red">{p.licence_verified_at ? "ใบอนุญาตหมดอายุ" : "ยังไม่ตรวจใบอนุญาต"}</Badge>}
                  {!p.owner && <Badge>ยังไม่มีบัญชีร้าน</Badge>}
                  <span className="num ml-auto text-sm text-muted">{p.fee_pct}% · เดือนนี้ {p.month.count} นัด · ค่าธรรมเนียม {formatTHB(p.month.fee)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
