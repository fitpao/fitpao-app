import Link from "next/link";
import { ExternalLink, Hourglass, Wallet } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/dates";
import { bankLine, describeChanges, type ProfileChanges } from "@/lib/coach";
import { coachCard, loadCoachPage } from "@/lib/coach-data";
import { dismissProfileDecision, withdrawProfileRequest } from "@/actions/coach";
import { CoachCardView } from "@/components/coach/coach-card";
import { ProfileForm } from "@/components/coach/profile-form";
import { CoachBasicsForm } from "@/components/coach/basics-form";
import { AdminNotice } from "@/components/admin/notice";
import { buttonClass } from "@/components/ui/button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "โปรไฟล์ของฉัน" };

type Req = { id: string; kind: "profile" | "bank"; changes: ProfileChanges; bank_code: string | null; account_last4: string | null; holder_name: string | null; status: string; note: string | null; created_at: string; decided_at: string | null; seen_at: string | null };
const KIND = { profile: "โปรไฟล์", bank: "บัญชีรับเงิน" } as const;
const STATUS = { pending: ["yellow", "รออนุมัติ"], approved: ["green", "อนุมัติแล้ว"], rejected: ["red", "ไม่อนุมัติ"], withdrawn: ["neutral", "ยกเลิกแล้ว"] } as const;

/**
 * โปรไฟล์ของฉัน: the page clients see (tap the name, or scan the QR on the business card), and changes to it,
 * which wait for the admin. The trainer reads their own rows under RLS; the page itself is built on the server.
 */
export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const supabase = await createClient();
  const db = createAdminClient();
  const [card, page, reqRes, bankRes] = await Promise.all([
    coachCard(me.id),
    loadCoachPage(db, me.id),
    supabase.from("coach_profile_requests").select("id, kind, changes, bank_code, account_last4, holder_name, status, note, created_at, decided_at, seen_at").in("kind", ["profile", "bank"]).order("created_at", { ascending: false }).limit(15),
    supabase.from("trainer_bank_accounts").select("bank_code, account_last4, holder_name, verified_at").maybeSingle(),
  ]);
  const reqs = (reqRes.data ?? []) as Req[];
  const waiting = reqs.find((r) => r.kind === "profile" && r.status === "pending");
  const waitingBank = reqs.find((r) => r.kind === "bank" && r.status === "pending");
  const news = reqs.filter((r) => (r.status === "approved" || r.status === "rejected") && !r.seen_at);
  const bank = bankRes.data as { bank_code: string; account_last4: string; holder_name: string; verified_at: string | null } | null;
  // previews of the trainer's own certificate files (short links)
  const certPaths = (page?.certs ?? []).map((c) => c.path).filter((p): p is string => !!p && !/\.pdf$/i.test(p));
  const signed = certPaths.length ? (await supabase.storage.from("kyc-docs").createSignedUrls(certPaths, 600)).data ?? [] : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="โปรไฟล์ของฉัน"
        description="สิ่งที่ลูกค้าเห็นเมื่อกดชื่อคุณหรือสแกน QR · รูป cover คำโปรย แนะนำตัว ประสบการณ์ ความเชี่ยวชาญ แก้ได้ทันที · ชื่อ รูปหน้า ใบรับรอง ลิงก์ รอแอดมินอนุมัติ"
        action={<Link href={`/coach/${me.id}`} target="_blank" className={buttonClass("secondary", "sm")}><ExternalLink size={16} aria-hidden /> ดูแบบลูกค้า</Link>}
      />

      {news.map((r) => (
        <div key={r.id} role="status" className={`flex flex-wrap items-center gap-3 rounded-[12px] px-4 py-3 text-[15px] ${r.status === "approved" ? "bg-green-soft" : "bg-red-soft"}`}>
          <span className="min-w-0 flex-1">
            {r.status === "approved" ? `แอดมินอนุมัติการแก้${KIND[r.kind] ?? "โปรไฟล์"}แล้ว` : `แอดมินยังไม่อนุมัติการแก้${KIND[r.kind] ?? "โปรไฟล์"}`}
            {r.note && <span className="block text-sm">เหตุผล: {r.note}</span>}
          </span>
          <form action={dismissProfileDecision}><input type="hidden" name="id" value={r.id} /><button type="submit" className={buttonClass("secondary", "sm")}>รับทราบ</button></form>
        </div>
      ))}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[380px_1fr] lg:items-start">
        <Panel className="p-5">
          {card ? <CoachCardView c={card} /> : <p className="text-[15px] text-muted">หน้าโค้ชยังไม่เปิด (บัญชีถูกระงับหรือยังไม่ได้รับอนุมัติ)</p>}
        </Panel>

        <div className="flex flex-col gap-5">
          <AdminNotice ok={sp.ok} error={sp.error} />
          {page && <CoachBasicsForm userId={me.id} back="/trainer/profile" v={{ coverUrl: card?.coverUrl ?? null, headline: page.headline ?? "", about: page.about ?? "", years: page.experience_years, specialties: page.specialties }} />}
          {waiting && page && (
            <Panel className="border-yellow">
              <PanelHeader title={<span className="inline-flex items-center gap-2"><Hourglass size={18} aria-hidden /> รอแอดมินอนุมัติ</span>} action={<span className="text-xs text-muted">ส่งเมื่อ {formatDateTime(waiting.created_at)}</span>} />
              <ul className="flex flex-col gap-1 px-4 py-3 text-[15px]">{describeChanges(page, waiting.changes).map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
              <form action={withdrawProfileRequest} className="border-t border-line px-4 py-3">
                <input type="hidden" name="kind" value="profile" />
                <button type="submit" className="text-sm font-medium text-red hover:underline">ยกเลิกคำขอนี้</button>
              </form>
            </Panel>
          )}

          <Panel>
            <PanelHeader title={waiting ? "แก้ใหม่ (แทนคำขอที่รออยู่)" : "ขอแก้ชื่อ รูปหน้า ใบรับรอง หรือลิงก์"} action={<Badge tone="yellow">รอแอดมินอนุมัติ</Badge>} />
            {page && (
              <ProfileForm
                userId={me.id}
                waiting={!!waiting}
                draft={{
                  name: page.name, headline: page.headline ?? "", about: page.about ?? "", years: page.experience_years, specialties: page.specialties.join(", "),
                  url: page.social_url ?? "", photoUrl: card?.photoUrl ?? null,
                  certs: page.certs.map((c) => ({ name: c.name, path: c.path, url: c.path ? signed.find((s) => s.path === c.path)?.signedUrl ?? null : null, verified: c.verified, saved: true })),
                }}
              />
            )}
          </Panel>

          <Panel>
            <PanelHeader title={<span className="inline-flex items-center gap-2"><Wallet size={18} aria-hidden /> บัญชีรับเงิน</span>} action={<Link href="/trainer/earnings#bank" className="text-sm font-medium text-brand-ink">เปลี่ยนบัญชี</Link>} />
            <div className="flex flex-col gap-1.5 px-4 py-3 text-[15px]">
              {bank ? <p>{bankLine(bank)} {bank.verified_at ? <Badge tone="green">ตรวจแล้ว</Badge> : <Badge>ยังไม่ได้ตรวจสมุดบัญชี</Badge>}</p> : <p className="text-muted">ยังไม่มีบัญชีรับเงิน</p>}
              {waitingBank && <p className="text-sm">รออนุมัติ: {bankLine({ bank_code: waitingBank.bank_code!, account_last4: waitingBank.account_last4!, holder_name: waitingBank.holder_name! })} — ระหว่างนี้ถอนเงินเข้าบัญชีเดิม</p>}
            </div>
          </Panel>

          {reqs.length > 0 && (
            <Panel>
              <PanelHeader title="ประวัติคำขอ" />
              <ul className="divide-y divide-line">
                {reqs.map((r) => {
                  const [tone, label] = STATUS[r.status as keyof typeof STATUS] ?? ["neutral", r.status];
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[15px]">
                      <span>{KIND[r.kind] ?? "โปรไฟล์"}</span>
                      <Badge tone={tone}>{label}</Badge>
                      {r.note && <span className="text-sm text-muted">· {r.note}</span>}
                      <span className="ml-auto text-xs text-muted">{formatDateTime(r.decided_at ?? r.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
