import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { bangkok } from "@/lib/onsite";
import { addDays } from "@/lib/dates";
import { KIND_LABEL, PERIOD_LABEL, SEASON_METRICS } from "@/lib/quests";
import { gymNames, questList } from "@/lib/quest-data";
import { getSwitches } from "@/lib/switches";
import { adminAddQuest, adminAddSponsorQuest, adminDecideVisit, adminToggleQuest } from "@/actions/admin-quests";
import { partners as promoPartners } from "@/lib/promo-data";
import { voucherTitle, type VoucherRow } from "@/lib/promo";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ภารกิจและเช็คอิน" };
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function AdminQuestsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const today = bangkok(Date.now()).date;
  const month = `${today.slice(0, 7)}-01`;
  const [sw, flaggedRes, quests, names, players, onBoard, week, claims, rewardsAll, rewardsUsed] = await Promise.all([
    getSwitches(),
    db.from("gym_visits").select("id, at, method, distance_m, flag, client:profiles!gym_visits_client_id_fkey(id, full_name), gym:gyms(name)").eq("status", "flagged").order("at").limit(100),
    questList({ all: true }), gymNames(),
    db.from("quest_players").select("client_id", { count: "exact", head: true }).eq("playing", true),
    db.from("quest_players").select("client_id", { count: "exact", head: true }).eq("playing", true).eq("board", true),
    db.from("gym_visits").select("method").gte("day", addDays(today, -6)).neq("status", "void").limit(10000),
    db.from("quest_claims").select("id", { count: "exact", head: true }).gte("created_at", `${month}T00:00:00+07:00`),
    db.from("quest_claims").select("id", { count: "exact", head: true }).not("reward_code", "is", null).gte("created_at", `${month}T00:00:00+07:00`),
    db.from("quest_claims").select("id", { count: "exact", head: true }).eq("reward_status", "used").gte("created_at", `${month}T00:00:00+07:00`),
  ]);
  const [ps, { data: codes }] = await Promise.all([promoPartners(), db.from("vouchers").select("id, partner_id, kind, value, detail").eq("active", true).order("created_at", { ascending: false }).limit(50)]);
  const flagged = (flaggedRes.data ?? []) as unknown as { id: string; at: string; method: string; distance_m: number | null; flag: string; client: { id: string; full_name: string } | null; gym: { name: string } | null }[];
  const by = (m: string) => (week.data ?? []).filter((v) => v.method === m).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ภารกิจและเช็คอิน" description="แต้มมาจากเหตุการณ์จริงเท่านั้น (บันทึกการฝึก เทรนเสร็จ เช็คอินยิม) ไม่ใช้น้ำหนักหรือข้อมูลสุขภาพ" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {!sw.quests && <p className="rounded-[16px] bg-yellow-soft px-4 py-2.5 text-[15px]">สวิตช์ “เช็คอินยิมและภารกิจ” ปิดอยู่ ลูกค้ายังไม่เห็นภารกิจ เปิดได้ที่ <Link href="/admin/settings" className="font-medium text-brand-ink underline">สวิตช์ฟีเจอร์</Link></p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Panel className="p-4"><p className="text-sm text-muted">ผู้เล่นที่เปิดภารกิจ</p><p className="num text-2xl font-semibold">{players.count ?? 0}</p><p className="text-xs text-muted">ขึ้นกระดาน {onBoard.count ?? 0}</p></Panel>
        <Panel className="p-4"><p className="text-sm text-muted">เช็คอิน 7 วัน</p><p className="num text-2xl font-semibold">{(week.data ?? []).length}</p><p className="text-xs text-muted">QR {by("qr")} · ตำแหน่ง {by("gps")}</p></Panel>
        <Panel className="p-4"><p className="text-sm text-muted">ภารกิจสำเร็จเดือนนี้</p><p className="num text-2xl font-semibold">{claims.count ?? 0}</p></Panel>
        <Panel className="p-4"><p className="text-sm text-muted">รางวัลเดือนนี้</p><p className="num text-2xl font-semibold">{rewardsUsed.count ?? 0}/{rewardsAll.count ?? 0}</p><p className="text-xs text-muted">ใช้แล้ว / ทั้งหมด</p></Panel>
      </div>

      <Panel>
        <PanelHeader title={`เช็คอินที่ถูกพักไว้ (${flagged.length})`} />
        <p className="border-b border-line px-4 py-2 text-sm text-muted">ระบบพักเช็คอินที่เดินทางจากยิมก่อนหน้าเร็วเกิน 120 กม./ชม. (มักเป็นแอปปลอมตำแหน่ง) ไม่นับแต้มจนกว่าจะตัดสิน ทุกการตัดสินถูกบันทึกและแจ้งลูกค้า</p>
        {flagged.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีเช็คอินผิดปกติ</p> : (
          <ul className="divide-y divide-line">
            {flagged.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[15px]">
                <span className="min-w-0">
                  <Link href={`/admin/users/${one(v.client)?.id}`} className="font-medium hover:underline">{one(v.client)?.full_name}</Link> · {one(v.gym)?.name}
                  <span className="block text-sm text-muted">{formatDateTime(v.at)} · {v.method === "qr" ? "QR" : `ตำแหน่ง ห่างยิม ${v.distance_m} ม.`} · {v.flag}</span>
                </span>
                <span className="flex gap-2">
                  <form action={adminDecideVisit}><input type="hidden" name="visit_id" value={v.id} /><input type="hidden" name="outcome" value="ok" /><SubmitButton size="sm">นับให้</SubmitButton></form>
                  <form action={adminDecideVisit}><input type="hidden" name="visit_id" value={v.id} /><input type="hidden" name="outcome" value="void" /><SubmitButton size="sm" variant="secondary">ไม่นับ</SubmitButton></form>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ภารกิจทั้งหมด" />
        <ul className="divide-y divide-line">
          {quests.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[15px]">
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-medium">{q.title}<Badge>{q.gym_id ? `ยิม: ${names.get(q.gym_id) ?? ""}` : q.kind === "sponsor" ? `สปอนเซอร์: ${ps.find((p) => p.id === q.partner_id)?.name ?? ""}` : KIND_LABEL[q.kind]}</Badge>{!q.active && <Badge tone="neutral">ปิด</Badge>}</span>
                <span className="block text-sm text-muted">{q.description} · +{q.xp} XP · {PERIOD_LABEL[q.period]}{q.reward_label ? ` · ${q.reward_label}` : ""}</span>
              </span>
              <form action={adminToggleQuest}><input type="hidden" name="quest_id" value={q.id} /><SubmitButton size="sm" variant="secondary">{q.active ? "ปิด" : "เปิด"}</SubmitButton></form>
            </li>
          ))}
        </ul>
        <form action={adminAddQuest} className="flex flex-col gap-3 border-t border-line p-4">
          <p className="font-medium">เพิ่มภารกิจซีซัน</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Label>ชื่อภารกิจ<Input name="title" required maxLength={60} placeholder="เช่น ซีซันปีใหม่" /></Label>
            <Label>คำอธิบาย<Input name="description" required maxLength={200} placeholder="เช่น เช็คอินยิม 10 วันในเดือนนี้" /></Label>
            <Label>เงื่อนไข<Select name="metric">{Object.entries(SEASON_METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</Select></Label>
            <div className="grid grid-cols-2 gap-3">
              <Label>จำนวน (N)<Input name="target" type="number" min={1} max={28} defaultValue={10} required className="num" /></Label>
              <Label>XP<Input name="xp" type="number" min={5} max={200} defaultValue={50} required className="num" /></Label>
            </div>
          </div>
          <p className="text-xs text-muted">ภารกิจซีซันให้ XP เท่านั้น รางวัลที่เคาน์เตอร์มาจากภารกิจของยิมพันธมิตร (ยิมตั้งเองที่หน้ายิม) ภารกิจสปอนเซอร์จากแบรนด์อยู่ด้านล่าง (ต้องมีพาร์ทเนอร์ที่ หลังบ้าน → ดีลและโฆษณา)</p>
          <div><SubmitButton>เพิ่มภารกิจ</SubmitButton></div>
        </form>
        {ps.length > 0 && (
          <form action={adminAddSponsorQuest} className="flex flex-col gap-3 border-t border-line p-4">
            <p className="font-medium">เพิ่มภารกิจสปอนเซอร์</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Label>สปอนเซอร์<Select name="partner_id">{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Label>
              <Label hint="โค้ดของสปอนเซอร์เดียวกัน ไม่ใส่ก็ได้ (ได้แค่ XP)">รางวัล<Select name="voucher_id" defaultValue=""><option value="">ไม่มี</option>{((codes ?? []) as (Pick<VoucherRow, "id" | "partner_id" | "kind" | "value" | "detail">)[]).map((v) => <option key={v.id} value={v.id}>{ps.find((p) => p.id === v.partner_id)?.name}: {voucherTitle(v)} {v.detail}</option>)}</Select></Label>
              <Label>ชื่อภารกิจ<Input name="title" required maxLength={60} placeholder="เช่น 5 วันใน 1 สัปดาห์" /></Label>
              <Label>คำอธิบาย<Input name="description" required maxLength={200} /></Label>
              <Label>เงื่อนไข<Select name="metric">{Object.entries(SEASON_METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</Select></Label>
              <div className="grid grid-cols-2 gap-3">
                <Label>จำนวน (N)<Input name="target" type="number" min={1} max={28} defaultValue={5} required className="num" /></Label>
                <Label>XP<Input name="xp" type="number" min={5} max={200} defaultValue={40} required className="num" /></Label>
              </div>
            </div>
            <p className="text-xs text-muted">ลูกค้าเห็นป้าย “สปอนเซอร์” พร้อมชื่อเสมอ แต้มมาจากการฝึกจริงเท่านั้น ไม่ให้ซื้อสินค้าเพื่อทำภารกิจ แสดงเมื่อเปิดสวิตช์ดีลและโฆษณา</p>
            <div><SubmitButton>เพิ่มภารกิจสปอนเซอร์</SubmitButton></div>
          </form>
        )}
      </Panel>
    </div>
  );
}
