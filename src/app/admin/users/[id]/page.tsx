import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, HeartPulse, ShieldOff, ShieldCheck } from "lucide-react";
import { AUDIT_LABEL, requireAdmin } from "@/lib/admin";
import { addDays, formatDateTime, formatThaiDate, toLocalISODate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { athleteEnabled } from "@/lib/switches";
import { membershipFrom, type SubscriptionWithPackage } from "@/lib/subscription";
import { loadRank, RANK_ORDER, RANKS } from "@/lib/rank";
import {
  adminApproveTrainer, adminAssignTrainer, adminResendApprovalEmail, adminCancelSubscription, adminClearTerms, adminEraseUser, adminExtendSubscription, adminMarkRefunded,
  adminNewInviteCode, adminRejectTrainer, adminSaveTerms, adminSetSuspended, adminUpdateProfile,
} from "@/actions/admin";
import { AdminNotice } from "@/components/admin/notice";
import { DocLink } from "@/components/admin/doc-link";
import { bankLine } from "@/lib/coach";
import { adminOpenCase } from "@/actions/cases";
import { adminClearCoachPrices } from "@/actions/admin-coach";
import { CATEGORY, OUTCOME, type CaseCategory, type CaseOutcome } from "@/lib/cases";
import { PayBadge } from "@/components/admin/pay-badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Avatar, Badge, Panel, PanelHeader } from "@/components/ui/misc";
import type { Profile } from "@/types/db";

export const metadata = { title: "ข้อมูลผู้ใช้" };

const ROLE = { trainer: "เทรนเนอร์", client: "ลูกค้า", admin: "ผู้ดูแลระบบ" } as const;
const SUB_STATUS: Record<string, string> = { pending: "รอชำระ", active: "ใช้งาน", past_due: "ค้างชำระ", canceled: "ยกเลิก", expired: "หมดอายุ" };
const INTAKE: Record<string, string> = { draft: "ยังไม่ส่ง", submitted: "รอโค้ชตรวจ", clearance: "รอใบรับรองแพทย์", approved: "อนุมัติแล้ว" };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5 text-[15px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}

export default async function AdminUserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, { ok, error }, athleteOn] = await Promise.all([params, searchParams, athleteEnabled()]);
  const { admin, db } = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: p } = await db.from("profiles").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const user = p as Profile;
  const back = `/admin/users/${id}`;
  const today = todayISO();
  const since30 = `${addDays(today, -30)}T00:00:00+07:00`;

  const isTrainer = user.role === "trainer";
  const [authRes, rels, subs, pays, intake, trainers, auditRes, checkins, meals, forms, msgs, clients, balance, payouts, bank, application, termsRow, standing] = await Promise.all([
    db.rpc("admin_user_auth", { p_user: id }).maybeSingle(),
    db.from("coaching_relationships").select("id, status, started_at, trainer:profiles!coaching_relationships_trainer_id_fkey(id, full_name)").eq("client_id", id).order("started_at", { ascending: false }),
    db.from("subscriptions").select("*, package:packages(*)").eq("client_id", id).order("created_at", { ascending: false }),
    db.from("payments").select("id, subscription_id, amount_satang, status, provider, created_at, paid_at, fee_pct, trainer_id, receipt_no").eq("client_id", id).order("created_at", { ascending: false }).limit(20),
    db.from("client_intakes").select("status, screening_level, submitted_at").eq("client_id", id).maybeSingle(),
    db.from("profiles").select("id, full_name").eq("role", "trainer").is("suspended_at", null).not("approved_at", "is", null).order("full_name"),
    db.from("admin_audit").select("id, action, detail, created_at, admin:profiles!admin_audit_admin_id_fkey(full_name)").eq("target_type", "user").eq("target_id", id).order("created_at", { ascending: false }).limit(15),
    db.from("workout_checkins").select("workout_id", { count: "exact", head: true }).eq("client_id", id).gte("completed_at", since30),
    db.from("meal_logs").select("id", { count: "exact", head: true }).eq("client_id", id).gte("created_at", since30),
    db.from("form_checks").select("id", { count: "exact", head: true }).eq("client_id", id),
    db.from("messages").select("id", { count: "exact", head: true }).eq("sender_id", id).gte("created_at", since30),
    db.from("coaching_relationships").select("started_at, client:profiles!coaching_relationships_client_id_fkey(id, full_name)").eq("trainer_id", id).eq("status", "active").order("started_at", { ascending: false }),
    user.role === "trainer" ? db.rpc("trainer_balance", { p_trainer: id }).maybeSingle() : Promise.resolve({ data: null }),
    db.from("payouts").select("id, amount_satang, status, requested_at, paid_at, failure_reason").eq("trainer_id", id).order("requested_at", { ascending: false }).limit(10),
    db.from("trainer_bank_accounts").select("bank_code, account_last4, holder_name").eq("trainer_id", id).maybeSingle(),
    isTrainer ? db.from("trainer_applications").select("certification, cert_files, experience_years, specialties, social_url, about, photo_path, id_card_path, id_selfie_path, legal_name, submitted_at").eq("trainer_id", id).maybeSingle() : Promise.resolve({ data: null }),
    isTrainer ? db.from("trainer_terms").select("fee_pct, hold_days, rank, rank_mode, until, note, updated_at").eq("trainer_id", id).maybeSingle() : Promise.resolve({ data: null }),
    isTrainer && user.approved_at ? loadRank(db, id) : Promise.resolve(null),
  ]);
  const { data: cases } = isTrainer ? await db.from("trainer_cases").select("id, category, status, outcome, opened_at").eq("trainer_id", id).order("opened_at", { ascending: false }).limit(10) : { data: [] };
  const openCase = (cases ?? []).find((x) => x.status === "open");
  // the coach's own online prices, approved from their requests (README 6.31)
  const { data: coachPriceRows } = isTrainer
    ? await db.from("coach_package_prices").select("price_satang, approved_at, package:packages(name, price_satang)").eq("trainer_id", id)
    : { data: [] };
  const myPrices = (coachPriceRows ?? []) as unknown as { price_satang: number; approved_at: string; package: { name: string; price_satang: number } | { name: string; price_satang: number }[] | null }[];
  const app = application.data as {
    certification: string; cert_files: { name: string; path: string }[] | null; experience_years: number; specialties: string | null; social_url: string | null; about: string | null;
    photo_path: string | null; id_card_path: string | null; id_selfie_path: string | null; legal_name: string | null; submitted_at: string;
  } | null;
  // the payout account sent with the application (approved together with the trainer)
  const { data: bankReq } = isTrainer && !user.approved_at
    ? await db.from("coach_profile_requests").select("bank_code, account_last4, holder_name, bank_book_path").eq("trainer_id", id).eq("kind", "bank").eq("status", "pending").maybeSingle()
    : { data: null };
  const missingDocs = app ? [
    !(app.cert_files ?? []).length && "ไฟล์ใบรับรอง", !app.photo_path && "รูปโปรไฟล์", !app.id_card_path && "บัตรประชาชน", !app.id_selfie_path && "เซลฟี่คู่บัตร", !bankReq && "บัญชีรับเงิน/สมุดบัญชี",
  ].filter(Boolean) as string[] : [];
  const terms = termsRow.data as { fee_pct: number | null; hold_days: number | null; rank: string | null; rank_mode: "floor" | "fixed"; until: string | null; note: string | null; updated_at: string } | null;
  const pendingTrainer = isTrainer && !user.approved_at && !user.suspended_at;
  const lastMail = (auditRes.data ?? []).find((a) => a.action === "approve_trainer" || a.action === "approval_email");
  const mailState = (lastMail?.detail as { email?: string; reason?: string } | null)?.email;
  const erased = !!user.erased_at;
  const auth = authRes.data as { email: string; created_at: string; last_sign_in_at: string | null; email_confirmed_at: string | null; banned_until: string | null } | null;
  const subRows = (subs.data ?? []) as SubscriptionWithPackage[];
  const member = membershipFrom(subRows);
  const activeRel = (rels.data ?? []).find((r) => r.status === "active");
  const coach = one(activeRel?.trainer) as { id: string; full_name: string } | null;
  const bal = balance.data as { available: number; pending: number; processing: number; paid_out: number } | null;
  const isAdmin = user.role === "admin";

  return (
    <div className="flex flex-col gap-5">
      <header className="page-band band-dark flex flex-wrap items-center gap-3">
        <Link href="/admin/users" className="hidden w-full items-center gap-1 text-sm text-white/80 hover:text-white md:inline-flex"><ArrowLeft size={16} aria-hidden /> ผู้ใช้ทั้งหมด</Link>
        <Avatar name={user.full_name} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-[24px] leading-tight font-bold md:text-[30px]">
            {user.full_name || "ไม่มีชื่อ"}
            <Badge tone={user.role === "trainer" ? "blue" : user.role === "admin" ? "yellow" : "neutral"}>{ROLE[user.role]}</Badge>
            {erased ? <Badge tone="neutral">ลบข้อมูลแล้ว</Badge> : user.suspended_at ? <Badge tone="red">ถูกระงับ</Badge> : pendingTrainer ? <Badge tone="yellow">รออนุมัติ</Badge> : null}
          </h1>
          <p className="text-sm text-muted">{auth?.email}</p>
        </div>
        {user.role === "client" && !erased && (
          <Link href={`${back}/health`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-medium hover:bg-surface-2">
            <HeartPulse size={16} aria-hidden /> ข้อมูลสุขภาพ
          </Link>
        )}
      </header>
      <AdminNotice ok={ok} error={error} />
      {user.suspended_at && (
        <p className="rounded-[10px] bg-red-soft px-4 py-3 text-[15px]">
          {erased ? `ลบข้อมูลส่วนตัวเมื่อ ${formatDateTime(user.erased_at!)}` : `ระงับเมื่อ ${formatDateTime(user.suspended_at)}${user.suspended_reason ? ` · ${user.suspended_reason}` : ""}`}
          {isTrainer && !erased && (clients.data ?? []).length > 0 && <> · ยังมีลูกค้า {(clients.data ?? []).length} คนผูกกับโค้ชคนนี้ {openCase ? <Link href={`/admin/cases/${openCase.id}`} className="font-medium underline">ย้ายลูกค้าที่แฟ้มคดี</Link> : "เปิดแฟ้มคดีด้านล่างเพื่อย้ายลูกค้าทั้งหมด"}</>}
        </p>
      )}

      {/* ---------------- trainer waiting for approval */}
      {pendingTrainer && (
        <Panel className="border-yellow">
          <PanelHeader title="ใบสมัครเทรนเนอร์" action={app && <span className="text-xs text-muted">ส่งเมื่อ {formatDateTime(app.submitted_at)}</span>} />
          {app ? (
            <dl className="divide-y divide-line">
              <Field label="ใบรับรอง / คุณวุฒิ">{app.certification}</Field>
              <Field label="ประสบการณ์"><span className="num">{app.experience_years} ปี</span></Field>
              <Field label="ความเชี่ยวชาญ">{app.specialties || "-"}</Field>
              <Field label="ลิงก์โปรไฟล์">
                {app.social_url ? <a href={app.social_url} target="_blank" rel="noopener noreferrer nofollow" className="break-words text-brand-ink hover:underline [overflow-wrap:anywhere]">{app.social_url}</a> : "-"}
              </Field>
              {app.about && <p className="px-4 py-2.5 text-[15px] whitespace-pre-wrap">{app.about}</p>}
              <Field label="ไฟล์ใบรับรอง">
                {(app.cert_files ?? []).length ? (
                  <ul className="flex flex-col gap-1">{(app.cert_files ?? []).map((c) => <li key={c.path}><DocLink path={c.path} kind="cert">{c.name}</DocLink></li>)}</ul>
                ) : "-"}
              </Field>
              <Field label="ชื่อตามบัตร">{app.legal_name || "-"}</Field>
              <Field label="ยืนยันตัวตน">
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {app.photo_path ? <DocLink path={app.photo_path} kind="photo">รูปโปรไฟล์</DocLink> : <span className="text-muted">ไม่มีรูปโปรไฟล์</span>}
                  {app.id_card_path ? <DocLink path={app.id_card_path} kind="id_card">บัตรประชาชน</DocLink> : <span className="text-muted">ไม่มีรูปบัตร</span>}
                  {app.id_selfie_path ? <DocLink path={app.id_selfie_path} kind="selfie">เซลฟี่คู่บัตร</DocLink> : <span className="text-muted">ไม่มีเซลฟี่</span>}
                </span>
              </Field>
              <Field label="บัญชีรับเงิน">
                {bankReq ? <span className="flex flex-wrap gap-x-3">{bankLine(bankReq as never)}{bankReq.bank_book_path && <DocLink path={bankReq.bank_book_path as string} kind="book">หน้าสมุดบัญชี</DocLink>}</span> : "-"}
              </Field>
              <p className="px-4 py-2.5 text-xs text-muted">เปิดไฟล์ได้ทีละไฟล์ ลิงก์ใช้ได้ 1 นาที ทุกครั้งที่เปิดถูกบันทึก (PDPA) เมื่ออนุมัติ บัตรและเซลฟี่จะถูกลบ ใบรับรองที่มีไฟล์ขึ้นเป็น &quot;ตรวจแล้ว&quot; บนหน้าโค้ช</p>
              {missingDocs.length > 0 && <p className="mx-4 mb-3 rounded-md bg-yellow-soft px-3 py-2 text-sm">ยังขาด: {missingDocs.join(", ")} — ผู้สมัครแนบเพิ่มได้จากหน้ารออนุมัติ</p>}
            </dl>
          ) : (
            <p className="p-4 text-[15px] text-muted">ยังไม่ได้ส่งใบสมัคร ติดต่อทาง {auth?.email}{user.phone ? ` หรือ ${user.phone}` : ""} ได้</p>
          )}
          <div className="flex flex-col gap-3 border-t border-line p-4 sm:flex-row sm:items-end sm:justify-between">
            <form action={adminApproveTrainer}>
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <ConfirmButton message={`อนุมัติ ${user.full_name} เป็นเทรนเนอร์? ${missingDocs.length ? `(ยังขาด ${missingDocs.join(", ")}) ` : ""}รหัสเชิญจะใช้ได้ หน้าโค้ชและบัญชีรับเงินเริ่มใช้ทันที`} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-green px-4 text-[15px] font-medium text-on-accent">
                <BadgeCheck size={18} aria-hidden /> อนุมัติ
              </ConfirmButton>
            </form>
            <form action={adminRejectTrainer} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <Label><span className="text-sm">เหตุผลที่ไม่อนุมัติ (ผู้สมัครเห็น)</span><Input name="reason" maxLength={250} required placeholder="เช่น ยังไม่มีใบรับรองที่ตรวจสอบได้" className="w-72 max-w-full" /></Label>
              <ConfirmButton message="ไม่อนุมัติใบสมัครนี้?" className="h-10 rounded-md border border-red px-3 text-sm font-medium text-red hover:bg-red-soft">ไม่อนุมัติ</ConfirmButton>
            </form>
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* ---------------- account */}
        <Panel>
          <PanelHeader title="บัญชี" />
          <dl className="divide-y divide-line">
            <Field label="อีเมล">{auth?.email ?? "-"}{auth && !auth.email_confirmed_at && <Badge tone="yellow">ยังไม่ยืนยัน</Badge>}</Field>
            <Field label="เบอร์โทร">{user.phone ?? "-"}</Field>
            <Field label="สมัครเมื่อ">{formatDateTime(user.created_at)}</Field>
            <Field label="เข้าใช้ล่าสุด">{auth?.last_sign_in_at ? formatDateTime(auth.last_sign_in_at) : "ยังไม่เคย"}</Field>
            {user.role === "trainer" && (
              <Field label="รหัสเชิญ">
                <span className="num font-semibold tracking-wider">{user.invite_code ?? "-"}</span>
                {!user.approved_at && <span className="block text-xs text-muted">ใช้ได้หลังอนุมัติ</span>}
              </Field>
            )}
            {isTrainer && user.approved_at && (
              <Field label="อีเมลแจ้งอนุมัติ">
                {mailState === "sent" ? <Badge tone="green">ส่งแล้ว {formatDateTime(lastMail!.created_at)}</Badge>
                  : mailState === "skipped" ? <Badge tone="yellow">ยังไม่ได้ส่ง (ไม่ได้ตั้งค่าอีเมล)</Badge>
                  : mailState === "failed" ? <Badge tone="red">ส่งไม่สำเร็จ</Badge>
                  : <span className="text-muted">-</span>}
              </Field>
            )}
            {user.role === "client" && <Field label="แบบประเมิน">{intake.data ? INTAKE[intake.data.status] ?? intake.data.status : "ยังไม่กรอก"}</Field>}
          </dl>
          {!isAdmin && !erased && (
            <details className="border-t border-line">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-brand-ink">แก้ชื่อ / เบอร์โทร</summary>
              <form action={adminUpdateProfile} className="flex flex-col gap-3 px-4 pb-4">
                <input type="hidden" name="user_id" value={id} />
                <input type="hidden" name="back" value={back} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Label>ชื่อ<Input name="full_name" defaultValue={user.full_name} maxLength={80} required /></Label>
                  <Label>เบอร์โทร<Input name="phone" defaultValue={user.phone ?? ""} maxLength={20} /></Label>
                </div>
                <SubmitButton size="sm" className="self-start">บันทึก</SubmitButton>
              </form>
            </details>
          )}
          {isTrainer && !erased && user.approved_at && !user.suspended_at && (
            <form action={adminResendApprovalEmail} className="border-t border-line px-4 py-3">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <SubmitButton size="sm" variant="secondary" pendingText="กำลังส่ง…">ส่งอีเมลแจ้งอนุมัติอีกครั้ง</SubmitButton>
            </form>
          )}
          {isTrainer && !erased && user.approved_at && (
            <form action={adminNewInviteCode} className="border-t border-line px-4 py-3">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <ConfirmButton message="ออกรหัสเชิญใหม่? รหัสเดิมจะใช้สมัครไม่ได้อีก (ลูกค้าเดิมไม่กระทบ)" className="text-sm font-medium text-brand-ink">ออกรหัสเชิญใหม่</ConfirmButton>
            </form>
          )}
        </Panel>

        {/* ---------------- client: coach + activity, trainer: clients + money */}
        {user.role === "client" && !erased && (
          <Panel>
            <PanelHeader title="เทรนเนอร์และการใช้งาน 30 วัน" />
            <dl className="divide-y divide-line">
              <Field label="เทรนเนอร์">{coach ? <Link href={`/admin/users/${coach.id}`} className="text-brand-ink hover:underline">{coach.full_name}</Link> : <span className="text-yellow">ยังไม่มี</span>}</Field>
              <Field label="ฝึกเสร็จ"><span className="num">{checkins.count ?? 0} ครั้ง</span></Field>
              <Field label="ส่งรูปอาหาร"><span className="num">{meals.count ?? 0} รูป</span></Field>
              <Field label="ข้อความที่ส่ง"><span className="num">{msgs.count ?? 0} ข้อความ</span></Field>
              <Field label="คลิปตรวจฟอร์มทั้งหมด"><span className="num">{forms.count ?? 0} คลิป</span></Field>
            </dl>
            <form action={adminAssignTrainer} className="flex flex-wrap items-end gap-2 border-t border-line px-4 py-3">
              <input type="hidden" name="client_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <Label>
                <span className="text-sm">เปลี่ยนเทรนเนอร์</span>
                <Select name="trainer_id" defaultValue={coach?.id ?? ""} className="min-w-52">
                  <option value="">— ไม่มีเทรนเนอร์ —</option>
                  {(trainers.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
                </Select>
              </Label>
              <ConfirmButton message="เปลี่ยนเทรนเนอร์ของลูกค้าคนนี้? เทรนเนอร์เดิมจะไม่เห็นข้อมูลลูกค้าอีก (ประวัติยังอยู่)" className="h-10 rounded-md border border-line bg-surface px-3 text-sm font-medium hover:bg-surface-2">บันทึก</ConfirmButton>
            </form>
          </Panel>
        )}
        {isTrainer && user.approved_at && (
          <Panel>
            <PanelHeader title="ลูกค้าและรายได้" />
            <dl className="divide-y divide-line">
              <Field label="ถอนได้"><span className="num font-semibold">{formatTHB(Number(bal?.available ?? 0))}</span></Field>
              <Field label="รอปลดยอด"><span className="num">{formatTHB(Number(bal?.pending ?? 0))}</span></Field>
              <Field label="กำลังโอน"><span className="num">{formatTHB(Number(bal?.processing ?? 0))}</span></Field>
              <Field label="โอนแล้วทั้งหมด"><span className="num">{formatTHB(Number(bal?.paid_out ?? 0))}</span></Field>
              <Field label="บัญชีรับเงิน">{bank.data ? `${bank.data.bank_code} ···${bank.data.account_last4} (${bank.data.holder_name})` : "ยังไม่เพิ่ม"}</Field>
            </dl>
            {myPrices.length > 0 && (
              <div className="border-t border-line px-4 py-3">
                <h3 className="text-sm font-semibold">ราคาเทรนออนไลน์ของโค้ช (อนุมัติจากคำขอ)</h3>
                <ul className="num mt-1 text-sm">
                  {myPrices.map((r, i) => { const pk = one(r.package); return <li key={i}>{pk?.name}: {formatTHB(r.price_satang)} <span className="text-muted">(ราคากลาง {formatTHB(pk?.price_satang ?? 0)})</span></li>; })}
                </ul>
                <form action={adminClearCoachPrices} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="trainer_id" value={id} />
                  <Input name="note" required maxLength={300} placeholder="เหตุผล (เทรนเนอร์เห็น)" aria-label="เหตุผลที่กลับไปใช้ราคากลาง" className="w-56" />
                  <ConfirmButton message="กลับไปใช้ราคากลางทุกแพ็กเกจ? ลูกค้าของโค้ชจ่ายราคากลางตั้งแต่การซื้อครั้งถัดไป" className="h-10 rounded-md border border-line bg-surface px-3 text-sm font-medium hover:bg-surface-2">กลับไปใช้ราคากลาง</ConfirmButton>
                </form>
              </div>
            )}
            <h3 className="border-t border-line px-4 pt-3 text-sm font-semibold">ลูกค้าปัจจุบัน ({(clients.data ?? []).length})</h3>
            <ul className="flex flex-wrap gap-1.5 px-4 py-3">
              {(clients.data ?? []).map((c) => {
                const x = one(c.client) as { id: string; full_name: string } | null;
                return x && <li key={x.id}><Link href={`/admin/users/${x.id}`} className="inline-block rounded-full border border-line px-2.5 py-1 text-sm hover:bg-surface-2">{x.full_name}</Link></li>;
              })}
              {(clients.data ?? []).length === 0 && <li className="text-sm text-muted">ยังไม่มี</li>}
            </ul>
          </Panel>
        )}
      </div>

      {/* ---------------- packages and payments */}
      {user.role === "client" && (
        <Panel>
          <PanelHeader
            title="แพ็กเกจ"
            action={<span className="text-sm text-muted">{member.current ? `${member.current.package.name} · เหลือ ${member.daysLeft} วัน` : member.expired ? "หมดแล้ว" : "ไม่มี"}</span>}
          />
          {subRows.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่เคยซื้อ</p> : (
            <ul className="divide-y divide-line">
              {subRows.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-[15px]">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{s.upgrade_of ? `อัปเกรด → ${s.package?.name}` : s.package?.name}</span>
                    <span className="block text-sm text-muted">
                      {s.current_period_start ? formatThaiDate(toLocalISODate(s.current_period_start), "short") : "-"} – {s.current_period_end ? formatThaiDate(toLocalISODate(s.current_period_end), "short") : "-"}
                    </span>
                  </span>
                  <Badge tone={s.status === "active" ? "green" : s.status === "pending" ? "yellow" : "neutral"}>{SUB_STATUS[s.status] ?? s.status}</Badge>
                  {s.status === "active" && !s.upgrade_of && (
                    <details className="w-full">
                      <summary className="cursor-pointer text-sm font-medium text-brand-ink">เพิ่มวัน / ยกเลิก</summary>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <form action={adminExtendSubscription} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="subscription_id" value={s.id} />
                          <input type="hidden" name="back" value={back} />
                          <Label><span className="text-sm">เพิ่มวัน</span><Input name="days" type="number" min={1} max={90} defaultValue={7} className="w-20" required /></Label>
                          <Label><span className="text-sm">เหตุผล</span><Input name="reason" maxLength={200} placeholder="เช่น ชดเชยระบบล่ม" className="w-56" /></Label>
                          <SubmitButton size="sm" variant="secondary">เพิ่มวัน</SubmitButton>
                        </form>
                        <form action={adminCancelSubscription}>
                          <input type="hidden" name="subscription_id" value={s.id} />
                          <input type="hidden" name="back" value={back} />
                          <ConfirmButton message="ยกเลิกแพ็กเกจนี้ทันที? ลูกค้าจะใช้งานต่อไม่ได้ (การคืนเงินต้องทำที่หน้าการชำระเงิน)" className="h-9 rounded-md px-3 text-sm font-medium text-red hover:bg-red-soft">ยกเลิกแพ็กเกจ</ConfirmButton>
                        </form>
                      </div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(pays.data ?? []).length > 0 && (
            <>
              <h3 className="border-t border-line px-4 pt-3 text-sm font-semibold">การชำระเงิน</h3>
              <ul className="divide-y divide-line">
                {(pays.data ?? []).map((pay) => (
                  <li key={pay.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[15px]">
                    <span className="w-32 text-sm text-muted">{formatDateTime(pay.created_at)}</span>
                    <span className="num flex-1 font-medium">{formatTHB(pay.amount_satang)}</span>
                    <PayBadge status={pay.status} />
                    {pay.receipt_no && <Link href={`/receipt/${pay.id}`} className="num text-sm text-brand-ink underline-offset-4 hover:underline">{pay.receipt_no}</Link>}
                    {pay.status === "succeeded" && (
                      <form action={adminMarkRefunded} className="flex items-center gap-2">
                        <input type="hidden" name="payment_id" value={pay.id} />
                        <input type="hidden" name="back" value={back} />
                        <label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" name="end_package" defaultChecked className="size-3.5" /> จบแพ็กเกจด้วย</label>
                        <ConfirmButton message={`บันทึกว่าคืนเงิน ${formatTHB(pay.amount_satang)} แล้ว? (คืนเงินจริงที่ dashboard ของ gateway ก่อน) ยอดนี้จะไม่นับเป็นรายได้ของโค้ช`} className="text-sm font-medium text-red">บันทึกคืนเงิน</ConfirmButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      )}

      {/* ---------------- trainer: special terms */}
      {isTrainer && standing && !erased && (
        <Panel>
          <PanelHeader
            title="ค่าธรรมเนียมและระดับ"
            action={terms && <Badge tone="blue">เงื่อนไขพิเศษ{terms.until ? ` ถึง ${formatThaiDate(terms.until, "short")}` : ""}</Badge>}
          />
          <dl className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
            {[
              ["ระดับตามผลงาน", RANKS[standing.earned].label],
              ["ระดับที่ใช้", RANKS[standing.rank].label],
              ["ค่าธรรมเนียมตอนนี้", `${standing.feePct}%`],
              ["เงินพร้อมถอนหลัง", `${standing.holdDays} วัน`],
            ].map(([k, v]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="num text-lg font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {terms && !standing.terms && <p className="border-b border-line bg-yellow-soft px-4 py-2 text-sm">เงื่อนไขพิเศษหมดอายุแล้ว ระบบกลับไปใช้ค่าตามระดับ</p>}
          <form action={adminSaveTerms} className="flex flex-col gap-3 p-4">
            <input type="hidden" name="user_id" value={id} />
            <input type="hidden" name="back" value={back} />
            <p className="text-sm text-muted">เว้นว่างช่องที่จะใช้ค่าตามระดับ มีผลกับการชำระเงินครั้งถัดไป รายการที่จ่ายแล้วไม่เปลี่ยน</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label hint={`ตามระดับ ${standing.table[standing.rank].feePct}%`}>ค่าธรรมเนียม (%)<Input name="fee_pct" type="number" inputMode="decimal" min={0} max={50} step={0.5} defaultValue={terms?.fee_pct ?? ""} className="num" /></Label>
              <Label hint={`ตามระดับ ${standing.table[standing.rank].holdDays} วัน`}>วันรอก่อนถอนได้<Input name="hold_days" type="number" inputMode="numeric" min={0} max={30} defaultValue={terms?.hold_days ?? ""} className="num" /></Label>
              <Label hint="เว้นว่าง = ไม่มีวันหมด">ใช้ถึงวันที่<Input name="until" type="date" min={today} defaultValue={terms?.until ?? ""} /></Label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-end">
              <Label>
                ระดับ
                <Select name="rank" defaultValue={terms?.rank ?? ""}>
                  <option value="">ตามผลงาน (อัตโนมัติ)</option>
                  {RANK_ORDER.map((r) => <option key={r} value={r}>{RANKS[r].label}</option>)}
                </Select>
              </Label>
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <legend className="sr-only">วิธีใช้ระดับ</legend>
                <label className="inline-flex items-center gap-1.5"><input type="radio" name="rank_mode" value="floor" defaultChecked={terms?.rank_mode !== "fixed"} /> อย่างน้อยระดับนี้ (ผลงานดันขึ้นได้)</label>
                <label className="inline-flex items-center gap-1.5"><input type="radio" name="rank_mode" value="fixed" defaultChecked={terms?.rank_mode === "fixed"} /> ล็อกที่ระดับนี้</label>
              </fieldset>
            </div>
            <Label hint="เห็นเฉพาะผู้ดูแล">หมายเหตุ / เหตุผล<Input name="note" maxLength={300} defaultValue={terms?.note ?? ""} placeholder="เช่น พาร์ทเนอร์ ISSA ปีแรก" /></Label>
            <SubmitButton size="sm" className="self-start">บันทึกเงื่อนไขพิเศษ</SubmitButton>
          </form>
          {terms && (
            <form action={adminClearTerms} className="border-t border-line px-4 py-3">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <ConfirmButton message="ยกเลิกเงื่อนไขพิเศษ แล้วกลับไปใช้ค่าตามระดับ?" className="text-sm font-medium text-red">ยกเลิกเงื่อนไขพิเศษ</ConfirmButton>
            </form>
          )}
        </Panel>
      )}

      {user.role === "trainer" && (payouts.data ?? []).length > 0 && (
        <Panel>
          <PanelHeader title="การถอนเงิน" action={<Link href="/admin/payouts" className="text-sm font-medium text-brand-ink">จัดการ</Link>} />
          <ul className="divide-y divide-line">
            {(payouts.data ?? []).map((po) => (
              <li key={po.id} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
                <span className="w-32 text-sm text-muted">{formatDateTime(po.requested_at)}</span>
                <span className="num flex-1 font-medium">{formatTHB(po.amount_satang)}</span>
                <Badge tone={po.status === "paid" ? "green" : po.status === "failed" ? "red" : "yellow"}>{po.status === "paid" ? "โอนแล้ว" : po.status === "failed" ? `ตีกลับ${po.failure_reason ? `: ${po.failure_reason}` : ""}` : "รอโอน"}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* ---------------- case files */}
      {isTrainer && !erased && (
        <Panel>
          <PanelHeader title="แฟ้มคดี" action={<Link href="/admin/cases" className="text-sm font-medium text-brand-ink">ทั้งหมด</Link>} />
          {(cases ?? []).length > 0 && (
            <ul className="divide-y divide-line">
              {(cases ?? []).map((x) => <li key={x.id}><Link href={`/admin/cases/${x.id}`} className="flex flex-wrap justify-between gap-2 px-4 py-2.5 text-[15px] hover:bg-surface-2"><span>{CATEGORY[x.category as CaseCategory]} <span className="text-sm text-muted">· {formatDateTime(x.opened_at as string)}</span></span><Badge tone={x.status === "open" ? "yellow" : "neutral"}>{x.status === "open" ? "เปิดอยู่" : OUTCOME[x.outcome as CaseOutcome]}</Badge></Link></li>)}
            </ul>
          )}
          {!openCase && (
            <form action={adminOpenCase} className="flex flex-col gap-3 border-t border-line p-4 first:border-t-0">
              <input type="hidden" name="trainer_id" value={id} />
              <Label>หมวดเรื่อง<Select name="category" defaultValue="no_show">{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Label>
              <Label>สรุปเรื่อง<Textarea name="summary" required minLength={5} maxLength={1000} rows={2} placeholder="ใครแจ้ง เรื่องอะไร เมื่อไร (ไม่ใส่ข้อมูลสุขภาพของลูกค้า)" /></Label>
              <div><SubmitButton size="sm" variant="secondary">เปิดแฟ้มคดี</SubmitButton></div>
            </form>
          )}
        </Panel>
      )}

      {/* ---------------- suspend + erase */}
      {!isAdmin && !erased && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
          <Panel>
            <PanelHeader title={user.suspended_at ? "ยกเลิกการระงับ" : "ระงับบัญชี"} />
            <form action={adminSetSuspended} className="flex flex-col gap-3 p-4">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="suspend" value={user.suspended_at ? "false" : "true"} />
              {user.suspended_at ? (
                <>
                  <p className="text-sm text-muted">ผู้ใช้จะเข้าสู่ระบบได้อีกครั้ง{user.role === "trainer" ? " และรหัสเชิญกลับมาใช้ได้" : ""}</p>
                  <ConfirmButton message="ยกเลิกการระงับบัญชีนี้?" className="inline-flex h-9 items-center gap-1.5 self-start rounded-md bg-green px-3 text-sm font-medium text-on-accent"><ShieldCheck size={16} aria-hidden /> ยกเลิกการระงับ</ConfirmButton>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">เข้าสู่ระบบไม่ได้ทันที ข้อมูลยังอยู่ครบ{user.role === "trainer" ? " · รหัสเชิญใช้ไม่ได้ · ถอนเงินไม่ได้" : ""}</p>
                  {isTrainer && !openCase && <Label hint="เปิดแฟ้มคดีให้อัตโนมัติ">หมวดเรื่อง<Select name="category" defaultValue="other">{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Label>}
                  {isTrainer && openCase && <p className="text-sm">บันทึกเข้า <Link href={`/admin/cases/${openCase.id}`} className="font-medium text-brand-ink">แฟ้มคดีที่เปิดอยู่</Link></p>}
                  <Label>เหตุผล (ผู้ใช้เห็น)<Input name="reason" maxLength={300} required placeholder="เช่น ชวนลูกค้าไปซื้อขายนอกแอป" /></Label>
                  <ConfirmButton message="ระงับบัญชีนี้?" className="inline-flex h-9 items-center gap-1.5 self-start rounded-md bg-red px-3 text-sm font-medium text-on-accent"><ShieldOff size={16} aria-hidden /> ระงับบัญชี</ConfirmButton>
                </>
              )}
            </form>
          </Panel>
          <Panel className="border-red/40">
            <PanelHeader title="ลบข้อมูลส่วนตัวตามคำขอ (PDPA)" />
            <form action={adminEraseUser} className="flex flex-col gap-3 p-4">
              <input type="hidden" name="user_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <p className="text-sm text-muted">
                ลบแบบประเมินสุขภาพ {athleteOn ? "ผลเลือด ความดัน ยา " : ""}สัดส่วน รูป คลิป ข้อความที่ผู้ใช้ส่ง โปรแกรมและแผนอาหาร และเปลี่ยนชื่อ/อีเมลเป็นนิรนาม
                เก็บไว้เฉพาะประวัติการชำระเงินตามกฎหมายบัญชี ย้อนกลับไม่ได้
              </p>
              <Label>พิมพ์คำว่า “ลบ” เพื่อยืนยัน<Input name="confirm" autoComplete="off" required className="w-32" /></Label>
              <ConfirmButton message="ลบข้อมูลส่วนตัวของผู้ใช้นี้ถาวร?" className="h-9 self-start rounded-md border border-red px-3 text-sm font-medium text-red hover:bg-red-soft">ลบข้อมูลส่วนตัว</ConfirmButton>
            </form>
          </Panel>
        </div>
      )}

      <Panel>
        <PanelHeader title="บันทึกการจัดการบัญชีนี้" action={<Link href={`/admin/audit?target=${id}`} className="text-sm font-medium text-brand-ink">ทั้งหมด</Link>} />
        {(auditRes.data ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {(auditRes.data ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2 text-sm">
                <span className="w-32 text-muted">{formatDateTime(a.created_at)}</span>
                <span className="font-medium">{AUDIT_LABEL[a.action] ?? a.action}</span>
                <span className="text-muted">โดย {(one(a.admin) as { full_name: string } | null)?.full_name ?? "-"}</span>
                {typeof (a.detail as { reason?: string })?.reason === "string" && <span className="w-full text-muted">“{(a.detail as { reason: string }).reason}”</span>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-xs text-muted">คุณ ({admin.full_name}) ดูหน้านี้ในฐานะผู้ดูแลระบบ การแก้ไขทุกอย่างถูกบันทึกไว้</p>
    </div>
  );
}
