import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { CATEGORY, NOTE_KIND, OUTCOME, signalLines, type CaseCategory, type CaseOutcome, type NoteKind } from "@/lib/cases";
import { packLabel, refundableLeft, USES_SESSION } from "@/lib/onsite";
import { todayISO } from "@/lib/dates";
import { reviewStats } from "@/lib/reviews";
import { adminCancelTrainerSessions, adminCaseNote, adminCloseCase, adminMoveClients } from "@/actions/cases";
import { adminRefundSessions } from "@/actions/admin-onsite";
import { AdminNotice } from "@/components/admin/notice";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "แฟ้มคดี" };
const DAYS = 90;
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function CasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: c } = await db.from("trainer_cases").select("id, trainer_id, category, summary, status, outcome, opened_at, closed_at, opener:profiles!trainer_cases_opened_by_fkey(full_name)").eq("id", id).maybeSingle();
  if (!c) notFound();
  const tid = c.trainer_id as string;
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const [{ data: t }, { data: notes }, { data: others }, { data: clients }, { data: trainers }, { data: sessions }, { data: packs }, { data: reviews }, { data: payouts }] = await Promise.all([
    db.from("profiles").select("full_name, suspended_at, suspended_reason, approved_at").eq("id", tid).maybeSingle(),
    db.from("case_notes").select("id, kind, body, created_at, author:profiles!case_notes_author_id_fkey(full_name)").eq("case_id", id).order("created_at"),
    db.from("trainer_cases").select("id, category, status, outcome, opened_at").eq("trainer_id", tid).neq("id", id).order("opened_at", { ascending: false }).limit(10),
    db.from("coaching_relationships").select("client:profiles!coaching_relationships_client_id_fkey(id, full_name)").eq("trainer_id", tid).eq("status", "active"),
    db.from("profiles").select("id, full_name").eq("role", "trainer").not("approved_at", "is", null).is("suspended_at", null).neq("id", tid).order("full_name"),
    db.from("onsite_sessions").select("id, status, trainer_late, disputed_at, resolved_at, starts_at, client_id").eq("trainer_id", tid).or(`starts_at.gte.${since},status.eq.booked`).limit(2000),
    db.from("session_packs").select("id, kind, sessions, refunded_sessions, total_satang, paid_at, expires_on, client:profiles!session_packs_client_id_fkey(full_name)").eq("trainer_id", tid).eq("status", "paid").limit(200),
    db.from("trainer_reviews").select("rating, hidden_at").eq("trainer_id", tid).limit(2000),
    db.from("payouts").select("id, amount_satang, requested_at").eq("trainer_id", tid).eq("status", "processing"),
  ]);
  const ss = sessions ?? [];
  const now = Date.now();
  const upcoming = ss.filter((s) => s.status === "booked" && Date.parse(s.starts_at as string) > now);
  const packIds = (packs ?? []).map((k) => k.id as string);
  const { data: used } = packIds.length ? await db.from("onsite_sessions").select("pack_id").in("pack_id", packIds).in("status", USES_SESSION) : { data: [] };
  const today = todayISO();
  const live = (packs ?? []).map((k) => ({ ...k, left: refundableLeft(k as { kind: string; sessions: number; refunded_sessions: number; paid_at: string }, (used ?? []).filter((u) => u.pack_id === k.id).length, today) })).filter((k) => k.left > 0);
  const shown = (reviews ?? []).filter((r) => !r.hidden_at);
  const stats = reviewStats(shown.map((r) => r.rating as number));
  const signals = signalLines({
    noShows: ss.filter((s) => s.status === "no_show_trainer" && (s.starts_at as string) >= since).length,
    lateCancels: ss.filter((s) => s.trainer_late && (s.starts_at as string) >= since).length,
    disputes: ss.filter((s) => s.disputed_at && !s.resolved_at).length,
    refundedSessions: 0, lowReviews: shown.filter((r) => (r.rating as number) <= 2).length, hiddenReviews: (reviews ?? []).length - shown.length,
    avgStars: stats.count ? stats.avg : null, reviews: stats.count,
  }, DAYS).filter((l) => l.label !== `ครั้งที่คืนเงินลูกค้า (${DAYS} วัน)`);
  const open = c.status === "open";
  const list = (clients ?? []).map((r) => one(r.client as unknown as { id: string; full_name: string } | null)).filter(Boolean) as { id: string; full_name: string }[];

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/cases" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ArrowLeft size={16} aria-hidden /> แฟ้มคดีทั้งหมด</Link>
      <PageHeader title={`แฟ้มคดี: ${t?.full_name ?? "เทรนเนอร์"}`} description={`${CATEGORY[c.category as CaseCategory]} · เปิดเมื่อ ${formatDateTime(c.opened_at as string)} โดย ${one(c.opener as unknown as { full_name: string } | null)?.full_name ?? "-"}`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={open ? "yellow" : "neutral"}>{open ? "เปิดอยู่" : `ปิดแล้ว · ${OUTCOME[c.outcome as CaseOutcome]}`}</Badge>
        {t?.suspended_at ? <Badge tone="red">บัญชีถูกระงับ</Badge> : <Badge tone="green">บัญชีใช้งานอยู่</Badge>}
        <Link href={`/admin/users/${tid}`} className="text-sm font-medium text-brand-ink">หน้าผู้ใช้ (ระงับ / ยกเลิกการระงับ)</Link>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        <Panel>
          <PanelHeader title="เรื่องและไทม์ไลน์" />
          <p className="border-b border-line px-4 py-3 text-[15px] whitespace-pre-line">{c.summary}</p>
          <ol className="divide-y divide-line">
            {(notes ?? []).map((n) => (
              <li key={n.id} className="px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted"><Badge tone={n.kind === "action" ? "blue" : n.kind === "evidence" ? "yellow" : "neutral"}>{NOTE_KIND[n.kind as NoteKind]}</Badge>{formatDateTime(n.created_at as string)} · {one(n.author as unknown as { full_name: string } | null)?.full_name ?? "-"}</p>
                <p className="mt-1 text-[15px] break-words whitespace-pre-line">{n.body}</p>
              </li>
            ))}
          </ol>
          {open && (
            <form action={adminCaseNote} className="flex flex-col gap-2 border-t border-line p-4">
              <input type="hidden" name="case_id" value={id} />
              <div className="flex flex-wrap gap-2"><Select name="kind" defaultValue="note" className="w-40" aria-label="ชนิด">{Object.entries(NOTE_KIND).filter(([k]) => k !== "action").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>
              <Textarea name="body" required maxLength={2000} rows={3} placeholder="เช่น โทรคุยกับลูกค้าแล้ว ยืนยันว่ามีการชวนโอนตรง 2 ครั้ง (ไม่ใส่ข้อมูลสุขภาพของใคร)" aria-label="บันทึก" />
              <div><SubmitButton size="sm">เพิ่มในไทม์ไลน์</SubmitButton></div>
              <p className="text-xs text-muted">แก้หรือลบไม่ได้หลังบันทึก เก็บหลักฐานไฟล์ไว้ในที่เก็บของบริษัท แล้วจดว่าอยู่ที่ไหน</p>
            </form>
          )}
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title={`ข้อมูลจากระบบ (${DAYS} วัน)`} />
            <ul className="divide-y divide-line">
              {signals.map((l) => <li key={l.label} className="flex justify-between gap-2 px-4 py-2 text-[15px]"><span>{l.label}</span><span className={`num ${l.bad ? "font-semibold text-red" : ""}`}>{l.n}</span></li>)}
              <li className="flex justify-between gap-2 px-4 py-2 text-[15px]"><span>คำขอถอนเงินรอโอน</span><span className={`num ${(payouts ?? []).length ? "font-semibold text-red" : ""}`}>{(payouts ?? []).length ? formatTHB((payouts ?? []).reduce((a, p) => a + (p.amount_satang as number), 0)) : "-"}</span></li>
            </ul>
            {(payouts ?? []).length > 0 && t?.suspended_at && <p className="border-t border-line px-4 py-2 text-sm text-red">ระงับอยู่: พักการโอนไว้จนกว่าจะตัดสินแฟ้ม (หน้าถอนเงินแสดงเตือน)</p>}
          </Panel>
          {(others ?? []).length > 0 && (
            <Panel>
              <PanelHeader title="แฟ้มอื่นของเทรนเนอร์คนนี้" />
              <ul className="divide-y divide-line">{(others ?? []).map((o) => <li key={o.id}><Link href={`/admin/cases/${o.id}`} className="flex justify-between gap-2 px-4 py-2 text-sm hover:bg-surface-2"><span>{CATEGORY[o.category as CaseCategory]}</span><span className="text-muted">{o.status === "open" ? "เปิดอยู่" : OUTCOME[o.outcome as CaseOutcome]}</span></Link></li>)}</ul>
            </Panel>
          )}
        </div>
      </div>

      {list.length > 0 && (
        <Panel>
          <PanelHeader title={`ย้ายลูกค้าออนไลน์ (${list.length} คน)`} />
          <form action={adminMoveClients} className="flex flex-col gap-3 p-4">
            <input type="hidden" name="from_id" value={tid} /><input type="hidden" name="case_id" value={id} />
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">{list.map((cl) => <li key={cl.id}><label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="client_id" value={cl.id} defaultChecked className="size-4" />{cl.full_name || "ลูกค้า"}</label></li>)}</ul>
            <Label>ไปที่เทรนเนอร์<Select name="to_id" required defaultValue=""><option value="" disabled>เลือกเทรนเนอร์ที่อนุมัติแล้ว</option>{(trainers ?? []).map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</Select></Label>
            <p className="text-xs text-muted">แพ็กเกจที่จ่ายแล้วใช้ต่อกับโค้ชคนใหม่ได้จนหมดอายุ โค้ชคนใหม่เห็นประวัติ โปรแกรม และแผนอาหารเดิม โค้ชคนเดิมเข้าถึงไม่ได้ทันที ทั้งสองฝ่ายได้แจ้งเตือน ค่าตอบแทนโค้ชคนใหม่สำหรับเวลาที่เหลือ ตกลงและบันทึกแยก (เงินที่จ่ายไปแล้วยังอยู่กับโค้ชคนเดิม)</p>
            <div><ConfirmButton message="ย้ายลูกค้าที่เลือกไปเทรนเนอร์คนใหม่?" className="inline-flex h-9 items-center rounded-md bg-navy px-3 text-sm font-medium text-white">ย้ายลูกค้า</ConfirmButton></div>
          </form>
        </Panel>
      )}

      {(upcoming.length > 0 || live.length > 0) && (
        <Panel>
          <PanelHeader title="ลูกค้าเทรนที่ยิม" />
          {upcoming.length > 0 && (
            <form action={adminCancelTrainerSessions} className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
              <input type="hidden" name="trainer_id" value={tid} /><input type="hidden" name="case_id" value={id} />
              <p className="text-[15px]">นัดที่จะถึง {upcoming.length} นัด · ยกเลิกแล้วไม่หักครั้งจากแพ็ก และแจ้งลูกค้า</p>
              <ConfirmButton message={`ยกเลิกนัดที่จะถึงทั้ง ${upcoming.length} นัด?`} className="inline-flex h-9 items-center rounded-md border border-line px-3 text-sm font-medium">ยกเลิกนัดทั้งหมด</ConfirmButton>
            </form>
          )}
          {live.length > 0 && (
            <ul className="divide-y divide-line">
              {live.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[15px]">
                  <span>{one(k.client as unknown as { full_name: string } | null)?.full_name ?? "ลูกค้า"} <span className="text-sm text-muted">· {packLabel(k as { kind: string; sessions: number })} · {k.kind === "monthly" ? `คืนได้ ${k.left} เดือนที่ยังไม่เริ่ม` : `เหลือ ${k.left} ครั้ง จาก ${k.sessions}`} · {formatTHB(k.total_satang as number)}</span></span>
                  <form action={adminRefundSessions} className="flex flex-wrap gap-2">
                    <input type="hidden" name="pack_id" value={k.id} /><input type="hidden" name="sessions" value={k.left} /><input type="hidden" name="case_id" value={id} />
                    <Input name="note" required maxLength={200} placeholder="เลขอ้างอิงการคืนเงิน" className="h-9 w-48" aria-label="เลขอ้างอิงการคืนเงิน" />
                    <SubmitButton size="sm" variant="secondary">บันทึกคืน {k.left} {k.kind === "monthly" ? "เดือน" : "ครั้ง"}</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <p className="border-t border-line px-4 py-2 text-xs text-muted">คืนเงินผ่าน gateway หรือโอนให้ลูกค้าก่อน แล้วบันทึกที่นี่ (ยอดคืน = ครั้งที่เหลือตามที่ลูกค้าจ่าย) หรือให้ลูกค้าเลือกเทรนเนอร์คนใหม่ในหน้าหาเทรนเนอร์</p>
        </Panel>
      )}

      {open && (
        <Panel>
          <PanelHeader title="ปิดแฟ้ม" />
          <form action={adminCloseCase} className="flex flex-col gap-3 p-4">
            <input type="hidden" name="case_id" value={id} />
            <Label>ผลการพิจารณา<Select name="outcome" required defaultValue={t?.suspended_at ? "suspended" : "warning"}>{Object.entries(OUTCOME).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Label>
            <Label>เหตุผล<Textarea name="note" required maxLength={1000} rows={2} placeholder="สรุปข้อเท็จจริงและเหตุผลของการตัดสิน" /></Label>
            <p className="text-xs text-muted">ผลต้องตรงกับสถานะบัญชี: ระงับชั่วคราว/ถาวร = บัญชีถูกระงับอยู่ · อื่นๆ = บัญชีใช้งานได้ (ระงับหรือยกเลิกที่หน้าผู้ใช้ก่อน) · ปิดแล้วเปิดกลับไม่ได้</p>
            <div><SubmitButton>ปิดแฟ้ม</SubmitButton></div>
          </form>
        </Panel>
      )}
    </div>
  );
}
