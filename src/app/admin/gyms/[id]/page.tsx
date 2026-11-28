import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Navigation, MapPin } from "lucide-react";
import { AUDIT_LABEL, requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { directionsLink, mapsLink } from "@/lib/geo";
import { one } from "@/lib/one";
import { adminAddGymStaff, adminRefundGymOrder, adminRemoveGymStaff, adminSetGymPartner, adminSetGymStatus } from "@/actions/gyms";
import { formatTHB } from "@/lib/format";
import { KIND_LABEL, POLICY, type GymProductKind, type TrainerPolicy } from "@/lib/gym";
import { getSwitches } from "@/lib/switches";
import { BANK_LABEL } from "@/lib/banks";
import { Input, Select } from "@/components/ui/field";
import { AdminNotice } from "@/components/admin/notice";
import { GymForm, type GymRow } from "@/components/admin/gym-form";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ข้อมูลยิม" };

interface Change { id: number; action: string; detail: Record<string, unknown> | null; created_at: string; admin: { full_name: string } | { full_name: string }[] | null }

export default async function AdminGymPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [gymRes, historyRes, staffRes, ordersRes, balRes, bankRes, sw] = await Promise.all([
    db.from("gyms").select("*").eq("id", id).maybeSingle(),
    db.from("admin_audit").select("id, action, detail, created_at, admin:profiles!admin_audit_admin_id_fkey(full_name)").eq("target_type", "gym").eq("target_id", id).order("created_at", { ascending: false }).limit(10),
    db.from("gym_staff").select("profile_id, role, person:profiles!gym_staff_profile_id_fkey(full_name)").eq("gym_id", id),
    db.from("gym_orders").select("id, kind, name, price_satang, status, paid_at, code, buyer:profiles!gym_orders_buyer_id_fkey(id, full_name)").eq("gym_id", id).in("status", ["paid", "refunded"]).order("paid_at", { ascending: false }).limit(20),
    db.rpc("gym_balance", { p_gym: id }).maybeSingle(),
    db.from("gym_bank_accounts").select("bank_code, account_last4, holder_name").eq("gym_id", id).maybeSingle(),
    getSwitches(),
  ]);
  const gym = gymRes.data as (GymRow & { partner?: boolean; paused?: boolean; trainer_policy?: TrainerPolicy }) | null;
  if (!gym) notFound();
  const bal = balRes.data as { available: number; pending: number; processing: number } | null;
  const bank = bankRes.data as { bank_code: string; account_last4: string } | null;
  const at = gym.lat != null && gym.lng != null ? { lat: gym.lat, lng: gym.lng } : null;
  const history = (historyRes.data ?? []) as Change[];

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/gyms" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ยิมทั้งหมด</Link>
      <PageHeader title={gym.name} description={[gym.area, gym.address].filter(Boolean).join(" · ") || undefined} action={gym.status === "hidden" ? <Badge tone="neutral">ซ่อนอยู่</Badge> : <Badge tone="green">แสดงอยู่</Badge>} />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel className="flex flex-wrap items-center gap-3 p-4">
        <MapPin size={20} className={at ? "text-green" : "text-muted"} aria-hidden />
        {at ? (
          <>
            <span className="num text-[15px]">{at.lat}, {at.lng}</span>
            <span className="ml-auto flex flex-wrap gap-2">
              <a href={mapsLink(at)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>เปิดใน Google Maps</a>
              <a href={directionsLink(at)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}><Navigation size={16} aria-hidden /> เส้นทาง</a>
            </span>
          </>
        ) : (
          <span className="text-[15px] text-muted">ยังไม่มีพิกัด วางลิงก์ Google Maps ในช่องตำแหน่งด้านล่าง</span>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ยิมพาร์ทเนอร์ (ขายในแอป)" action={gym.partner ? <Badge tone="green">เปิดขาย{gym.paused ? " · ยิมปิดชั่วคราว" : ""}</Badge> : <Badge tone="neutral">ยังไม่เปิดขาย</Badge>} />
        <div className="flex flex-col gap-3 p-4 text-[15px]">
          {!sw.gyms && <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">สวิตช์ยิมพาร์ทเนอร์ยังปิดอยู่ ผู้ใช้ยังไม่เห็นยิมใด ๆ (เปิดที่ สวิตช์ฟีเจอร์)</p>}
          <p className="text-sm text-muted">เทรนเนอร์ข้างนอก: {gym.trainer_policy ? `${POLICY[gym.trainer_policy].short} ${POLICY[gym.trainer_policy].label}` : "-"} · ยิมตั้งราคาและนโยบายเองที่หน้ายิม</p>
          {bal && (
            <p className="num text-sm">เงินของยิม: ถอนได้ {formatTHB(Number(bal.available))} · รอเคลียร์ {formatTHB(Number(bal.pending))} · กำลังโอน {formatTHB(Number(bal.processing))}
              {bank ? ` · บัญชี ${BANK_LABEL[bank.bank_code] ?? bank.bank_code} ···${bank.account_last4}` : " · ยังไม่มีบัญชีรับเงิน"}</p>
          )}
          <form action={adminSetGymPartner}>
            <input type="hidden" name="gym_id" value={gym.id} />
            <input type="hidden" name="partner" value={gym.partner ? "off" : "on"} />
            {gym.partner ? (
              <ConfirmButton message={`ปิดขายในแอปของ ${gym.name}? บัตรที่ขายไปแล้วยังใช้ได้`} className={buttonClass("secondary", "sm", "text-red")}>ปิดขายในแอป</ConfirmButton>
            ) : (
              <SubmitButton size="sm">เปิดขายในแอป</SubmitButton>
            )}
          </form>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="ทีมงานยิม (เข้าหน้า /gym)" />
        <ul className="divide-y divide-line">
          {((staffRes.data ?? []) as { profile_id: string; role: string; person: { full_name: string } | { full_name: string }[] | null }[]).map((s) => (
            <li key={s.profile_id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[15px]">
              <Link href={`/admin/users/${s.profile_id}`} className="min-w-0 flex-1 font-medium hover:underline">{one(s.person)?.full_name || "ผู้ใช้"}</Link>
              <Badge tone={s.role === "owner" ? "blue" : "neutral"}>{s.role === "owner" ? "เจ้าของ" : "พนักงาน"}</Badge>
              <form action={adminRemoveGymStaff}>
                <input type="hidden" name="gym_id" value={gym.id} />
                <input type="hidden" name="user_id" value={s.profile_id} />
                <ConfirmButton message="เอาออกจากทีมงานยิมนี้?" className="text-sm font-medium text-red">เอาออก</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
        <form action={adminAddGymStaff} className="flex flex-wrap items-end gap-2 border-t border-line p-4">
          <input type="hidden" name="gym_id" value={gym.id} />
          <Input name="email" type="email" required placeholder="อีเมลบัญชีที่สมัครไว้แล้ว" className="min-w-0 flex-1" aria-label="อีเมล" />
          <Select name="role" defaultValue="owner" className="w-36" aria-label="บทบาท"><option value="owner">เจ้าของยิม</option><option value="staff">พนักงาน</option></Select>
          <SubmitButton size="sm" variant="secondary">เพิ่ม</SubmitButton>
          <p className="w-full text-xs text-muted">เจ้าของยิม: ตั้งราคา นโยบาย บัญชีรับเงิน และขอถอน · พนักงาน: สแกนเคาน์เตอร์และดูยอดขาย แอดมินแก้บัญชีรับเงินของยิมไม่ได้</p>
        </form>
      </Panel>

      {(ordersRes.data ?? []).length > 0 && (
        <Panel>
          <PanelHeader title="ขายล่าสุด" />
          <ul className="divide-y divide-line">
            {((ordersRes.data ?? []) as { id: string; kind: GymProductKind; name: string; price_satang: number; status: string; paid_at: string; code: string; buyer: { id: string; full_name: string } | { id: string; full_name: string }[] | null }[]).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                <span className="w-32 text-sm text-muted">{formatDateTime(o.paid_at)}</span>
                <span className="min-w-0 flex-1">{one(o.buyer)?.full_name || "ผู้ใช้"} <span className="text-sm text-muted">· {o.name} ({KIND_LABEL[o.kind]}) · {o.code}</span></span>
                <span className="num font-medium">{formatTHB(o.price_satang)}</span>
                {o.status === "refunded" ? <Badge tone="red">คืนเงินแล้ว</Badge> : (
                  <details className="w-full">
                    <summary className="cursor-pointer text-sm text-muted">บันทึกคืนเงิน</summary>
                    <form action={adminRefundGymOrder} className="mt-2 flex flex-wrap gap-2">
                      <input type="hidden" name="gym_id" value={gym.id} />
                      <input type="hidden" name="order_id" value={o.id} />
                      <Input name="note" required maxLength={200} placeholder="เหตุผล / เลขอ้างอิงคืนเงินใน Beam" className="h-9 min-w-0 flex-1" aria-label="เหตุผล" />
                      <ConfirmButton message="คืนเงินใน Beam แล้วใช่ไหม? บัตรนี้จะใช้ไม่ได้อีก และยอดออกจากเงินของยิม" className="h-9 rounded-md border border-line px-3 text-sm font-medium text-red">บันทึกคืนเงิน</ConfirmButton>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="แก้ข้อมูล" />
        <GymForm gym={gym} />
      </Panel>

      <Panel className="flex flex-wrap items-center gap-3 p-4">
        <p className="min-w-0 flex-1 text-[15px] text-muted">
          {gym.status === "active" ? "ซ่อนแล้วผู้ใช้ไม่เห็นยิมนี้ ข้อมูลและประวัติยังอยู่ แสดงกลับได้" : "ยิมนี้ซ่อนอยู่ ผู้ใช้ไม่เห็น"}
        </p>
        <form action={adminSetGymStatus}>
          <input type="hidden" name="gym_id" value={gym.id} />
          <input type="hidden" name="status" value={gym.status === "active" ? "hidden" : "active"} />
          {gym.status === "active" ? (
            <ConfirmButton message={`ซ่อน ${gym.name}? ผู้ใช้จะไม่เห็นยิมนี้จนกว่าจะแสดงอีกครั้ง`} className={buttonClass("secondary", "sm", "text-red")}>ซ่อนยิม</ConfirmButton>
          ) : (
            <SubmitButton size="sm">แสดงยิมอีกครั้ง</SubmitButton>
          )}
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="ประวัติการแก้" />
        {history.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่มี</p>
        ) : (
          <ul className="divide-y divide-line">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
                <span className="w-32 text-muted">{formatDateTime(h.created_at)}</span>
                <span className="font-medium">{AUDIT_LABEL[h.action] ?? h.action}</span>
                {h.detail?.changed && typeof h.detail.changed === "object" ? <span className="text-muted">{Object.keys(h.detail.changed).map((k) => FIELD[k] ?? k).join(", ")}</span> : null}
                <span className="ml-auto text-muted">โดย {one(h.admin)?.full_name ?? "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

const FIELD: Record<string, string> = { name: "ชื่อ", area: "ย่าน", address: "ที่อยู่", lat: "พิกัด", lng: "พิกัด", maps_url: "ลิงก์แผนที่", open_hours: "เวลาเปิด", amenities: "สิ่งอำนวยความสะดวก", counter_price_satang: "ค่าเข้า" };
