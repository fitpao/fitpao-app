import Link from "next/link";
import { Download, FileCheck, HeartPulse, KeyRound, Mail, Trash2, UserPen } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { business } from "@/lib/business";
import { formatDateTime, formatThaiDate, toLocalISODate } from "@/lib/dates";
import { LEGAL, legalHref, type LegalKind } from "@/lib/legal";
import { cancelDataRequest, requestDataRight, requestDeletion, withdrawHealthConsent } from "@/actions/privacy";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Profile } from "@/types/db";

interface Consent { kind: LegalKind; version: string; accepted_at: string; withdrawn_at: string | null; source: string }
interface DataRequest { id: string; kind: string; status: string; details: string | null; created_at: string; due_at: string; resolved_at: string | null; resolution: string | null }

const KIND: Record<string, string> = { export: "ดาวน์โหลดข้อมูล", delete: "ลบบัญชี", correct: "แก้ไขข้อมูล", object: "คัดค้าน/ระงับการใช้", other: "อื่น ๆ" };
const STATUS: Record<string, { label: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
  open: { label: "รอดำเนินการ", tone: "yellow" }, done: { label: "เสร็จแล้ว", tone: "green" }, rejected: { label: "ปฏิเสธ", tone: "red" }, canceled: { label: "ยกเลิก", tone: "neutral" },
};

/** PDPA self-service for clients and trainers: consents, download, health-consent withdrawal, requests */
export async function PrivacyCenter({ profile, notice }: { profile: Profile; notice: { ok?: string; error?: string } }) {
  const supabase = await createClient();
  const [consentsRes, requestsRes, intakeRes] = await Promise.all([
    supabase.from("consents").select("kind, version, accepted_at, withdrawn_at, source").eq("user_id", profile.id).order("accepted_at", { ascending: false }),
    supabase.from("data_requests").select("id, kind, status, details, created_at, due_at, resolved_at, resolution").eq("user_id", profile.id).order("created_at", { ascending: false }).limit(20),
    profile.role === "client" ? supabase.from("client_intakes").select("consent_at").eq("client_id", profile.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const consents = (consentsRes.data ?? []) as Consent[];
  const requests = (requestsRes.data ?? []) as DataRequest[];
  const latest = new Map<string, Consent>();
  consents.forEach((c) => latest.has(c.kind) || latest.set(c.kind, c));
  const health = latest.get("health");
  const healthOn = profile.role === "client" && !!health && !health.withdrawn_at && !!(intakeRes.data as { consent_at: string | null } | null)?.consent_at;
  const openDelete = requests.find((r) => r.kind === "delete" && r.status === "open");
  const b = business();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ข้อมูลส่วนตัวและความยินยอม" description="สิทธิของคุณตาม พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล (PDPA) จัดการเองได้ที่นี่" />
      {(notice.ok || notice.error) && (
        <p role="status" className={`rounded-md px-4 py-2.5 text-[15px] ${notice.error ? "bg-red-soft text-red" : "bg-green-soft text-green"}`}>{notice.error ?? notice.ok}</p>
      )}

      <Panel>
        <PanelHeader title={<span className="inline-flex items-center gap-2"><FileCheck size={18} aria-hidden /> เอกสารที่คุณยอมรับ</span>} />
        <ul className="divide-y divide-line">
          {(["terms", "privacy", ...(profile.role === "trainer" ? ["trainer"] : ["health", "disclaimer", "refund"])] as LegalKind[]).map((k) => {
            const c = latest.get(k);
            const current = c && c.version === LEGAL[k].version && !c.withdrawn_at;
            return (
              <li key={k} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[15px]">
                <Link href={legalHref(k)} className="font-medium underline-offset-4 hover:underline">{LEGAL[k].title}</Link>
                <span className="flex items-center gap-2 text-sm text-muted">
                  {c ? <>ฉบับ {c.version} · {formatDateTime(c.withdrawn_at ?? c.accepted_at)}</> : "ยังไม่ได้ให้"}
                  {c?.withdrawn_at ? <Badge tone="neutral">ถอนแล้ว</Badge> : current ? <Badge tone="green">ฉบับปัจจุบัน</Badge> : c ? <Badge tone="yellow">มีฉบับใหม่</Badge> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel className="flex flex-col gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold"><Download size={18} aria-hidden /> ดาวน์โหลดข้อมูลของฉัน</h2>
        <p className="text-[15px] text-muted">ไฟล์ JSON รวมข้อมูลบัญชี บันทึกทั้งหมด แชท การชำระเงิน และความยินยอม เปิดด้วยโปรแกรมอ่านข้อความทั่วไปหรือนำไปใช้กับบริการอื่นได้</p>
        <a href="/account/export" className={buttonClass("secondary", "md", "self-start")} download>ดาวน์โหลด (.json)</a>
      </Panel>

      {profile.role === "client" && (
        <Panel className="flex flex-col gap-3 p-4">
          <h2 className="flex items-center gap-2 font-semibold"><HeartPulse size={18} aria-hidden /> ความยินยอมข้อมูลสุขภาพ</h2>
          {healthOn ? (
            <>
              <p className="text-[15px]">ให้ความยินยอมแล้วเมื่อ {formatDateTime(health!.accepted_at)} (ฉบับ {health!.version}) โค้ชที่ดูแลคุณเห็นแบบประเมินสุขภาพ</p>
              <details className="rounded-md border border-line px-3.5 py-3">
                <summary className="cursor-pointer text-[15px] font-medium text-red">ถอนความยินยอม</summary>
                <form action={withdrawHealthConsent} className="mt-3 flex flex-col gap-3">
                  <p className="text-sm leading-6">ระบบจะลบแบบประเมินสุขภาพ (PAR-Q+ โรค ยา อาการบาดเจ็บ) ไฟล์จากแพทย์ และบันทึกสุขภาพนักกีฬาทั้งหมดทันที กู้คืนไม่ได้ โค้ชจะวางแผนต่อไม่ได้จนกว่าคุณจะกรอกแบบประเมินใหม่ แพ็กเกจยังอยู่ครบ แนะนำให้ดาวน์โหลดข้อมูลเก็บไว้ก่อน</p>
                  <Label>พิมพ์คำว่า ถอน เพื่อยืนยัน<Input name="confirm" autoComplete="off" required className="max-w-40" /></Label>
                  <SubmitButton variant="danger" className="self-start" pendingText="กำลังลบ…">ถอนและลบข้อมูลสุขภาพ</SubmitButton>
                </form>
              </details>
            </>
          ) : (
            <p className="text-[15px] text-muted">
              {health?.withdrawn_at ? `ถอนแล้วเมื่อ ${formatDateTime(health.withdrawn_at)} ` : "ยังไม่ได้ให้ความยินยอม "}
              ให้ความยินยอมได้ตอนกรอก <Link href="/client/intake" className="font-medium text-brand-ink underline underline-offset-4">แบบประเมินสุขภาพ</Link>
            </p>
          )}
        </Panel>
      )}

      <Panel className="flex flex-col gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold"><UserPen size={18} aria-hidden /> ขอแก้ไข คัดค้าน หรือระงับการใช้ข้อมูล</h2>
        <form action={requestDataRight} className="flex flex-col gap-3">
          <Label>
            ประเภทคำขอ
            <Select name="kind" defaultValue="correct" className="max-w-xs">
              <option value="correct">แก้ไขข้อมูลให้ถูกต้อง</option>
              <option value="object">คัดค้านหรือขอระงับการใช้ข้อมูล</option>
              <option value="other">เรื่องอื่นเกี่ยวกับข้อมูลส่วนตัว</option>
            </Select>
          </Label>
          <Label>รายละเอียด<Textarea name="details" rows={3} maxLength={1000} required placeholder="เช่น ชื่อสะกดผิด ขอแก้เป็น…" /></Label>
          <SubmitButton variant="secondary" className="self-start">ส่งคำขอ</SubmitButton>
        </form>
        <p className="text-sm text-muted">ทีมงานตอบภายใน 30 วัน ข้อมูลส่วนใหญ่ เช่น ชื่อ เบอร์โทร บันทึกร่างกาย แก้เองได้ทันทีในแอป</p>
      </Panel>

      <Panel className="flex flex-col gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold"><Trash2 size={18} aria-hidden /> ลบบัญชีและข้อมูล</h2>
        {openDelete ? (
          <div className="flex flex-col gap-3">
            <p className="rounded-md bg-yellow-soft px-3.5 py-2.5 text-[15px]">ส่งคำขอลบบัญชีแล้วเมื่อ {formatDateTime(openDelete.created_at)} ทีมงานจะลบภายใน {formatThaiDate(toLocalISODate(openDelete.due_at), "short")}</p>
            <form action={cancelDataRequest}>
              <input type="hidden" name="id" value={openDelete.id} />
              <SubmitButton variant="secondary" pendingText="กำลังยกเลิก…">ยกเลิกคำขอลบ</SubmitButton>
            </form>
          </div>
        ) : (
          <details className="rounded-md border border-line px-3.5 py-3">
            <summary className="cursor-pointer text-[15px] font-medium text-red">ขอลบบัญชี</summary>
            <form action={requestDeletion} className="mt-3 flex flex-col gap-3">
              <p className="text-sm leading-6">
                เราจะลบข้อมูลส่วนตัว บันทึก แชทที่คุณส่ง รูปและวิดีโอทั้งหมดภายใน 30 วัน แล้วปิดบัญชี
                ประวัติการชำระเงินและใบเสร็จเก็บไว้ 5 ปีตามกฎหมายภาษี{profile.role === "client" ? " วันที่เหลือในแพ็กเกจจะสิ้นสุดเมื่อลบ" : " ยอดรายได้ที่ถอนได้ให้ถอนก่อน ลูกค้าของคุณจะถูกย้ายไปโค้ชคนอื่น"}
              </p>
              <Label>เหตุผล (ไม่บังคับ)<Input name="details" maxLength={300} /></Label>
              <Label>พิมพ์คำว่า ลบ เพื่อยืนยัน<Input name="confirm" autoComplete="off" required className="max-w-40" /></Label>
              <SubmitButton variant="danger" className="self-start" pendingText="กำลังส่ง…">ส่งคำขอลบบัญชี</SubmitButton>
            </form>
          </details>
        )}
      </Panel>

      {requests.length > 0 && (
        <Panel>
          <PanelHeader title="คำขอของฉัน" />
          <ul className="divide-y divide-line">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 px-4 py-3 text-[15px]">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{KIND[r.kind] ?? r.kind}</span>
                  <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
                </span>
                <span className="text-sm text-muted">
                  {formatDateTime(r.created_at)}{r.status === "open" ? ` · ตอบภายใน ${formatThaiDate(toLocalISODate(r.due_at), "short")}` : r.resolution ? ` · ${r.resolution}` : ""}
                </span>
                {r.status === "open" && r.kind !== "delete" && (
                  <form action={cancelDataRequest}>
                    <input type="hidden" name="id" value={r.id} />
                    <button type="submit" className="text-sm text-muted underline underline-offset-4 hover:text-ink">ยกเลิกคำขอ</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel className="flex flex-col gap-2 p-4 text-[15px]">
        <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={18} aria-hidden /> ความปลอดภัยของบัญชี</h2>
        <Link href="/reset-password" className="self-start font-medium text-brand-ink underline underline-offset-4">เปลี่ยนรหัสผ่าน</Link>
      </Panel>

      <p className="flex items-start gap-2 text-sm text-muted">
        <Mail size={16} className="mt-0.5 shrink-0" aria-hidden />
        <span>ติดต่อเจ้าหน้าที่คุ้มครองข้อมูลส่วนบุคคล: {b.dpoEmail} · อ่าน <Link href="/legal/privacy" className="underline underline-offset-4">ประกาศความเป็นส่วนตัว</Link> · ร้องเรียน สคส. ที่ pdpc.or.th</span>
      </p>
    </div>
  );
}
