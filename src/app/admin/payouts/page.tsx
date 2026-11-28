import Link from "next/link";
import { Eye } from "lucide-react";
import { audit, requireAdmin } from "@/lib/admin";
import { bankKey } from "@/lib/payouts";
import { groupAccount, unseal } from "@/lib/payouts/seal";
import { BANK_LABEL } from "@/lib/banks";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { adminResolvePayout } from "@/actions/admin";
import { AdminNotice } from "@/components/admin/notice";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "การถอนเงิน" };

type Payout = {
  id: string; amount_satang: number; status: string; bank_code: string; account_last4: string; account_enc: string | null; requested_at: string; paid_at: string | null; provider_ref: string | null; failure_reason: string | null;
  trainer: { id: string; full_name: string; suspended_at: string | null } | null; gym: { id: string; name: string; status: string } | null;
};
const COLS = "id, amount_satang, status, bank_code, account_last4, account_enc, requested_at, paid_at, provider_ref, failure_reason, trainer:profiles!payouts_trainer_id_fkey(id, full_name, suspended_at), gym:gyms(id, name, status)";
const who = (p: Payout) => p.gym ? { name: p.gym.name, href: `/admin/gyms/${p.gym.id}`, tag: "ยิม" } : { name: p.trainer?.full_name ?? "-", href: p.trainer ? `/admin/users/${p.trainer.id}` : "#", tag: "เทรนเนอร์" };

export default async function AdminPayouts({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; reveal?: string }> }) {
  const sp = await searchParams;
  const { admin, db } = await requireAdmin();
  const [open, recent] = await Promise.all([
    db.from("payouts").select(COLS).eq("status", "processing").order("requested_at"),
    db.from("payouts").select(COLS).neq("status", "processing").order("requested_at", { ascending: false }).limit(30),
  ]);
  const fix = (rows: unknown[] | null) => (rows ?? []).map((r) => ({ ...(r as Payout), trainer: one((r as { trainer: unknown }).trainer), gym: one((r as { gym: unknown }).gym) })) as Payout[];
  const queue = fix(open.data);
  const done = fix(recent.data);
  const total = queue.reduce((a, p) => a + p.amount_satang, 0);
  // the full account number, for one request at a time, only while it waits for the transfer; each look is audited
  const key = bankKey();
  const shown = queue.find((p) => p.id === sp.reveal);
  const number = shown && key ? unseal(shown.account_enc, key) : null;
  if (shown && number) await audit(db, admin.id, "view_bank_account", "payout", shown.id, { owner: who(shown).tag, name: who(shown).name, last4: shown.account_last4 });

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="การถอนเงิน (เทรนเนอร์และยิม)" description={queue.length ? `รอโอน ${queue.length} คำขอ รวม ${formatTHB(total)}` : "ไม่มีคำขอค้าง"} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <p className="rounded-[14px] bg-surface-2 px-4 py-3 text-sm text-muted">
        ช่วงแรกแอดมินโอนเอง: กด “ดูเลขบัญชี” (ทุกครั้งถูกบันทึก) โอนจากแอปธนาคารของบริษัท แล้วใส่เลขอ้างอิงและกด “โอนแล้ว” คำขอที่ผิดปกติให้ตีกลับ ยอดจะคืนเข้ายอดถอนได้ แอดมินแก้บัญชีรับเงินของเทรนเนอร์หรือยิมไม่ได้
      </p>
      {!key && <p role="alert" className="rounded-[14px] bg-yellow-soft px-4 py-2.5 text-[15px]">ยังไม่ได้ตั้ง BANK_ACCOUNT_KEY บนเซิร์ฟเวอร์ จึงเปิดดูเลขบัญชีเต็มไม่ได้ และเทรนเนอร์/ยิมยังเพิ่มบัญชีรับเงินไม่ได้ (README หัวข้อ 6.15)</p>}
      {queue.length === 0 ? <EmptyState title="ไม่มีคำขอรอโอน" body="คำขอถอนเงินใหม่ของเทรนเนอร์และยิมจะขึ้นที่นี่" /> : (
        <Panel>
          <PanelHeader title="รอโอน" />
          <ul className="divide-y divide-line">
            {queue.map((p) => (
              <li key={p.id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium"><Badge tone={p.gym ? "blue" : "neutral"}>{who(p).tag}</Badge> <Link href={who(p).href} className="hover:underline">{who(p).name}</Link> <span className="num ml-1 font-semibold">{formatTHB(p.amount_satang)}</span></p>
                  {(p.trainer?.suspended_at || (p.gym && p.gym.status !== "active")) && <p className="mt-1 rounded-md bg-red-soft px-2 py-1 text-sm text-red">บัญชี{p.trainer ? "ถูกระงับ" : "ยิมไม่ได้เปิดใช้งาน"}: พักการโอนไว้ ตรวจแฟ้มคดีก่อน</p>}
                  <p className="text-sm text-muted">{BANK_LABEL[p.bank_code] ?? p.bank_code} ···{p.account_last4} · ขอเมื่อ {formatDateTime(p.requested_at)}</p>
                  {shown?.id === p.id ? (
                    number
                      ? <p className="num mt-1 inline-block rounded-md bg-yellow-soft px-3 py-1.5 text-lg font-semibold tracking-wide">{BANK_LABEL[p.bank_code] ?? p.bank_code} {groupAccount(number)}</p>
                      : <p className="mt-1 text-sm text-red">ไม่มีเลขบัญชีเต็มสำหรับคำขอนี้ (บันทึกบัญชีไว้ก่อนตั้งกุญแจ) ให้ตีกลับ แล้วให้{who(p).tag}บันทึกบัญชีใหม่และขอถอนอีกครั้ง</p>
                  ) : (
                    <Link href={`/admin/payouts?reveal=${p.id}`} className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-brand-ink"><Eye size={15} aria-hidden /> ดูเลขบัญชีเพื่อโอน</Link>
                  )}
                </div>
                <form action={adminResolvePayout} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="payout_id" value={p.id} />
                  <input type="hidden" name="back" value="/admin/payouts" />
                  <input type="hidden" name="outcome" value="paid" />
                  <Input name="note" placeholder="เลขอ้างอิงการโอน" maxLength={200} className="h-9 w-44" aria-label="เลขอ้างอิงการโอน" />
                  <ConfirmButton message={`ยืนยันว่าโอน ${formatTHB(p.amount_satang)} ให้ ${who(p).name} แล้ว?`} className="h-9 rounded-md bg-green px-3 text-sm font-medium text-on-accent">โอนแล้ว</ConfirmButton>
                </form>
                <form action={adminResolvePayout} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="payout_id" value={p.id} />
                  <input type="hidden" name="back" value="/admin/payouts" />
                  <input type="hidden" name="outcome" value="failed" />
                  <Input name="note" placeholder="เหตุผลที่ตีกลับ" maxLength={200} required className="h-9 w-44" aria-label="เหตุผลที่ตีกลับ" />
                  <ConfirmButton message="ตีกลับคำขอนี้? ยอดจะคืนเข้ายอดถอนได้" className="h-9 rounded-md border border-line px-3 text-sm font-medium text-red hover:bg-red-soft">ตีกลับ</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {done.length > 0 && (
        <Panel>
          <PanelHeader title="ล่าสุด" />
          <ul className="divide-y divide-line">
            {done.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[15px]">
                <span className="w-32 text-sm text-muted">{formatDateTime(p.requested_at)}</span>
                <span className="min-w-0 flex-1 truncate">{who(p).name} <span className="text-xs text-muted">· {who(p).tag}</span></span>
                <span className="num font-medium">{formatTHB(p.amount_satang)}</span>
                <Badge tone={p.status === "paid" ? "green" : "red"}>{p.status === "paid" ? "โอนแล้ว" : "ตีกลับ"}</Badge>
                {(p.provider_ref || p.failure_reason) && <span className="w-full text-sm text-muted">{p.provider_ref ? `อ้างอิง ${p.provider_ref}` : p.failure_reason}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
