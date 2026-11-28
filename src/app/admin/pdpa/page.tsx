import Link from "next/link";
import { AlertTriangle, Download, FileText, ShieldCheck } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { business } from "@/lib/business";
import { formatDateTime, formatThaiDate, toLocalISODate } from "@/lib/dates";
import { BREACH_STEPS, LAWYER_REVIEW, ROPA } from "@/lib/pdpa";
import { LEGAL, LEGAL_ORDER, legalHref } from "@/lib/legal";
import { adminLogBreach, adminResolveDataRequest, adminUpdateBreach } from "@/actions/pdpa";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "PDPA" };

const KIND: Record<string, string> = { export: "ดาวน์โหลดข้อมูล", delete: "ลบบัญชี", correct: "แก้ไขข้อมูล", object: "คัดค้าน/ระงับการใช้", other: "อื่น ๆ" };
const RISK = { none: { label: "ไม่มีความเสี่ยง", tone: "neutral" }, risk: { label: "มีความเสี่ยง: แจ้ง สคส.", tone: "yellow" }, high: { label: "เสี่ยงสูง: แจ้ง สคส. + ผู้ใช้", tone: "red" } } as const;
const H72 = 72 * 3_600_000;

interface Req { id: string; user_id: string; kind: string; status: string; details: string | null; created_at: string; due_at: string; resolved_at: string | null; resolution: string | null; user: { full_name: string; role: string } | null }
interface Breach { id: string; detected_at: string; summary: string; data_kinds: string | null; affected_count: number | null; risk: keyof typeof RISK; pdpc_notified_at: string | null; users_notified_at: string | null; actions: string | null; closed_at: string | null }

function hoursLeft(fromIso: string, now: number) {
  const h = Math.floor((new Date(fromIso).getTime() + H72 - now) / 3_600_000);
  return h;
}

export default async function AdminPdpaPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const now = Date.now();
  const [openRes, closedRes, breachRes] = await Promise.all([
    db.from("data_requests").select("*, user:profiles!data_requests_user_id_fkey(full_name, role)").eq("status", "open").order("due_at"),
    db.from("data_requests").select("*, user:profiles!data_requests_user_id_fkey(full_name, role)").neq("status", "open").neq("kind", "export").order("resolved_at", { ascending: false }).limit(15),
    db.from("data_breaches").select("*").order("detected_at", { ascending: false }).limit(20),
  ]);
  const open = (openRes.data ?? []) as Req[];
  const closed = (closedRes.data ?? []) as Req[];
  const breaches = (breachRes.data ?? []) as Breach[];
  const overdue = open.filter((r) => new Date(r.due_at).getTime() < now).length;
  const soon = open.filter((r) => new Date(r.due_at).getTime() - now < 7 * 86_400_000).length;
  const b = business();
  const missing = [
    !process.env.BUSINESS_NAME && "BUSINESS_NAME", !process.env.BUSINESS_ADDRESS && "BUSINESS_ADDRESS", !process.env.CONTACT_EMAIL && "CONTACT_EMAIL", !process.env.DPO_EMAIL && "DPO_EMAIL",
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="PDPA" description="คำขอใช้สิทธิ (ตอบภายใน 30 วัน) เหตุข้อมูลรั่วไหล (แจ้ง สคส. ภายใน 72 ชม.) และบันทึกกิจกรรมการประมวลผล (ROPA)" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {missing.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-[10px] bg-yellow-soft px-4 py-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>ยังไม่ได้ตั้งค่า {missing.join(", ")} ใน Vercel หน้าเอกสารกฎหมายและใบเสร็จจะแสดงข้อความ [ตั้ง …] แทนข้อมูลจริง</span>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "คำขอที่รอ", value: open.length, tone: open.length ? "text-ink" : "text-muted" },
          { label: "ครบกำหนดใน 7 วัน", value: soon, tone: soon ? "text-yellow" : "text-muted" },
          { label: "เลยกำหนด", value: overdue, tone: overdue ? "text-red" : "text-muted" },
          { label: "เหตุรั่วไหลที่ยังเปิด", value: breaches.filter((x) => !x.closed_at).length, tone: breaches.some((x) => !x.closed_at) ? "text-red" : "text-muted" },
        ].map((t) => (
          <Panel key={t.label} className="p-4">
            <p className="text-sm text-muted">{t.label}</p>
            <p className={`num mt-1 text-2xl font-semibold ${t.tone}`}>{t.value}</p>
          </Panel>
        ))}
      </div>

      {/* ---------------- data-subject requests */}
      <Panel>
        <PanelHeader title="คำขอใช้สิทธิที่รอดำเนินการ" />
        {open.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีคำขอค้าง</p> : (
          <ul className="divide-y divide-line">
            {open.map((r) => {
              const late = new Date(r.due_at).getTime() < now;
              return (
                <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-[15px]">
                    <Badge tone={r.kind === "delete" ? "red" : "yellow"}>{KIND[r.kind] ?? r.kind}</Badge>
                    <Link href={`/admin/users/${r.user_id}`} className="font-medium underline-offset-4 hover:underline">{r.user?.full_name || "ผู้ใช้"}</Link>
                    <span className="text-sm text-muted">{r.user?.role === "trainer" ? "เทรนเนอร์" : "ลูกค้า"} · ส่งเมื่อ {formatDateTime(r.created_at)}</span>
                    <span className={`ml-auto text-sm font-medium ${late ? "text-red" : "text-muted"}`}>{late ? "เลยกำหนด " : "ครบกำหนด "}{formatThaiDate(toLocalISODate(r.due_at), "short")}</span>
                  </div>
                  {r.details && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">{r.details}</p>}
                  {r.kind === "delete" ? (
                    <p className="text-sm text-muted">
                      ลบที่ <Link href={`/admin/users/${r.user_id}`} className="font-medium text-brand-ink underline underline-offset-4">หน้าผู้ใช้ → ลบข้อมูลตาม PDPA</Link> คำขอจะปิดเองเมื่อลบ
                      ถ้ามีเหตุให้เก็บไว้ (เช่น ข้อพิพาทค้างอยู่) ปฏิเสธพร้อมเหตุผลด้านล่าง
                    </p>
                  ) : null}
                  <details>
                    <summary className="cursor-pointer text-sm font-medium text-brand-ink">{r.kind === "delete" ? "ปฏิเสธคำขอ" : "บันทึกผล"}</summary>
                    <form action={adminResolveDataRequest} className="mt-2 flex flex-col gap-2">
                      <input type="hidden" name="id" value={r.id} />
                      <Select name="status" defaultValue={r.kind === "delete" ? "rejected" : "done"} className="max-w-xs">
                        {r.kind !== "delete" && <option value="done">ดำเนินการแล้ว</option>}
                        <option value="rejected">ปฏิเสธ (ระบุเหตุผลตามกฎหมาย)</option>
                      </Select>
                      <Textarea name="resolution" rows={2} maxLength={1000} required placeholder="ผู้ใช้จะเห็นข้อความนี้และได้รับทางอีเมล" />
                      <SubmitButton size="sm" variant="secondary" className="self-start">บันทึก</SubmitButton>
                    </form>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {closed.length > 0 && (
        <Panel>
          <PanelHeader title="คำขอที่ปิดแล้วล่าสุด" />
          <ul className="divide-y divide-line">
            {closed.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <Badge tone={r.status === "done" ? "green" : r.status === "rejected" ? "red" : "neutral"}>{r.status === "done" ? "เสร็จ" : r.status === "rejected" ? "ปฏิเสธ" : "ยกเลิก"}</Badge>
                <span className="font-medium">{KIND[r.kind] ?? r.kind}</span>
                <span className="text-muted">{r.user?.full_name} · {r.resolved_at ? formatDateTime(r.resolved_at) : ""}</span>
                {r.resolution && <span className="w-full text-muted md:w-auto md:flex-1 md:truncate">{r.resolution}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* ---------------- breaches */}
      <Panel>
        <PanelHeader title="เหตุข้อมูลรั่วไหล" />
        {breaches.length > 0 && (
          <ul className="divide-y divide-line border-b border-line">
            {breaches.map((x) => {
              const left = hoursLeft(x.detected_at, now);
              const mustNotify = x.risk !== "none" && !x.pdpc_notified_at && !x.closed_at;
              return (
                <li key={x.id} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={RISK[x.risk].tone}>{RISK[x.risk].label}</Badge>
                    <span className="text-sm text-muted">ทราบเหตุ {formatDateTime(x.detected_at)}{x.affected_count != null ? ` · ${x.affected_count} คน` : ""}</span>
                    {x.closed_at ? <Badge tone="green">ปิดแล้ว</Badge> : mustNotify && (
                      <span className={`ml-auto text-sm font-semibold ${left < 24 ? "text-red" : "text-ink"}`}>{left > 0 ? `เหลือ ${left} ชม. ต้องแจ้ง สคส.` : `เลย 72 ชม. มา ${-left} ชม. แจ้งทันทีพร้อมเหตุผลที่ล่าช้า`}</span>
                    )}
                  </div>
                  <p>{x.summary}</p>
                  {x.data_kinds && <p className="text-sm text-muted">ข้อมูลที่เกี่ยวข้อง: {x.data_kinds}</p>}
                  <p className="text-sm text-muted">
                    แจ้ง สคส.: {x.pdpc_notified_at ? formatDateTime(x.pdpc_notified_at) : "ยัง"} · แจ้งผู้ใช้: {x.users_notified_at ? formatDateTime(x.users_notified_at) : x.risk === "high" ? "ยัง (ต้องแจ้ง)" : "ไม่จำเป็น"}
                  </p>
                  {x.actions && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">สิ่งที่แก้ไข: {x.actions}</p>}
                  {!x.closed_at && (
                    <div className="flex flex-wrap gap-2">
                      {!x.pdpc_notified_at && x.risk !== "none" && (
                        <form action={adminUpdateBreach}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="step" value="pdpc" /><SubmitButton size="sm" variant="secondary">แจ้ง สคส. แล้ว</SubmitButton></form>
                      )}
                      {!x.users_notified_at && x.risk === "high" && (
                        <form action={adminUpdateBreach}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="step" value="users" /><SubmitButton size="sm" variant="secondary">แจ้งผู้ใช้แล้ว</SubmitButton></form>
                      )}
                      <details className="w-full">
                        <summary className="cursor-pointer text-sm font-medium text-brand-ink">ปิดเหตุการณ์</summary>
                        <form action={adminUpdateBreach} className="mt-2 flex flex-col gap-2">
                          <input type="hidden" name="id" value={x.id} /><input type="hidden" name="step" value="close" />
                          <Textarea name="actions" rows={2} maxLength={2000} required placeholder="สาเหตุ สิ่งที่แก้ไข และสิ่งที่ปรับเพื่อไม่ให้เกิดซ้ำ" />
                          <SubmitButton size="sm" variant="secondary" className="self-start">ปิดเหตุการณ์</SubmitButton>
                        </form>
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <details className="px-4 py-3">
          <summary className="cursor-pointer text-[15px] font-medium text-red">บันทึกเหตุการณ์ใหม่</summary>
          <form action={adminLogBreach} className="mt-3 grid gap-3 md:grid-cols-2">
            <Label>เวลาที่ทราบเหตุ (เวลาไทย)<Input type="datetime-local" name="detected_at" required /></Label>
            <Label>
              ระดับความเสี่ยงต่อสิทธิของผู้ใช้
              <Select name="risk" defaultValue="risk">
                <option value="none">ไม่มีความเสี่ยง (ไม่ต้องแจ้ง แต่บันทึกเหตุผล)</option>
                <option value="risk">มีความเสี่ยง: แจ้ง สคส. ใน 72 ชม.</option>
                <option value="high">เสี่ยงสูง: แจ้ง สคส. และผู้ใช้</option>
              </Select>
            </Label>
            <Label className="md:col-span-2">เกิดอะไรขึ้น<Textarea name="summary" rows={3} maxLength={2000} required /></Label>
            <Label>ข้อมูลที่เกี่ยวข้อง<Input name="data_kinds" maxLength={500} placeholder="เช่น อีเมล ข้อมูลสุขภาพ" /></Label>
            <Label>จำนวนคนที่ได้รับผลกระทบ (ประมาณ)<Input name="affected_count" inputMode="numeric" className="num" /></Label>
            <SubmitButton variant="danger" className="self-start">บันทึกเหตุการณ์</SubmitButton>
          </form>
        </details>
      </Panel>

      <Panel>
        <PanelHeader title={<span className="inline-flex items-center gap-2"><AlertTriangle size={18} aria-hidden /> แผนรับมือข้อมูลรั่วไหล</span>} />
        <ol className="divide-y divide-line">
          {BREACH_STEPS.map((s, i) => (
            <li key={s.when} className="flex gap-3 px-4 py-3 text-[15px]">
              <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold">{i + 1}</span>
              <span><b className="font-medium">{s.when}</b> — {s.what}</span>
            </li>
          ))}
        </ol>
        <p className="border-t border-line px-4 py-3 text-sm text-muted">ผู้ประสานงาน: {b.dpoName} · {b.dpoEmail} · เทรนเนอร์ต้องแจ้งเหตุที่สงสัยภายใน 24 ชม. ตามสัญญาเทรนเนอร์</p>
      </Panel>

      {/* ---------------- ROPA */}
      <Panel>
        <PanelHeader
          title={<span className="inline-flex items-center gap-2"><ShieldCheck size={18} aria-hidden /> บันทึกรายการกิจกรรมการประมวลผล (ROPA)</span>}
          action={<a href="/admin/pdpa/ropa.csv" className={buttonClass("secondary", "sm")}><Download size={16} aria-hidden /> CSV</a>}
        />
        <p className="px-4 pt-3 text-sm text-muted">ผู้ควบคุมข้อมูล: {b.name} · DPO: {b.dpoEmail}</p>
        <div className="overflow-x-auto p-4">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="bg-surface-2">
              <tr>{["กิจกรรม", "ข้อมูล", "วัตถุประสงค์", "ฐานทางกฎหมาย", "เก็บนาน", "ผู้รับข้อมูล", "ต่างประเทศ"].map((h) => <th key={h} className="px-2.5 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROPA.map((r) => (
                <tr key={r.activity} className="align-top">
                  <td className="px-2.5 py-2 font-medium">{r.activity}<span className="block font-normal text-muted">{r.subjects}</span></td>
                  <td className="px-2.5 py-2">{r.data}</td>
                  <td className="px-2.5 py-2">{r.purpose}</td>
                  <td className="px-2.5 py-2">{r.basis}</td>
                  <td className="px-2.5 py-2">{r.retention}</td>
                  <td className="px-2.5 py-2">{r.recipients}</td>
                  <td className="px-2.5 py-2">{r.transfer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={<span className="inline-flex items-center gap-2"><FileText size={18} aria-hidden /> เอกสารกฎหมาย (ร่าง) และสิ่งที่ต้องให้ทนายตรวจก่อนรับเงินจริง</span>} />
        <ul className="divide-y divide-line border-b border-line">
          {LEGAL_ORDER.map((k) => (
            <li key={k} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[15px]">
              <Link href={legalHref(k)} className="font-medium underline-offset-4 hover:underline">{LEGAL[k].title}</Link>
              <span className="text-sm text-muted">ฉบับ {LEGAL[k].version} · {LEGAL[k].when}</span>
            </li>
          ))}
        </ul>
        <ul className="flex list-disc flex-col gap-1.5 py-3 pr-4 pl-9 text-[15px]">
          {LAWYER_REVIEW.map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="border-t border-line px-4 py-3 text-sm text-muted">แก้ข้อความแล้ว ให้เพิ่มเลขเวอร์ชันใน src/lib/legal.ts ผู้ใช้ทุกคนจะถูกขอให้ยอมรับฉบับใหม่ในการเข้าใช้ครั้งถัดไป</p>
      </Panel>
    </div>
  );
}
