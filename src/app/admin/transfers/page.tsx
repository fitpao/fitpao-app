import Link from "next/link";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { findTransferTarget, getTransferAccount, qrPictureUrl, SLIP_COLUMNS, type SlipRow, type TransferTarget } from "@/lib/transfer-data";
import { formatAccountNo, TRANSFER_KIND_LABEL } from "@/lib/transfer";
import { activeProviderId } from "@/lib/payments";
import { adminApproveTransfer, adminRejectTransfer } from "@/actions/transfer";
import { AdminNotice } from "@/components/admin/notice";
import { TransferAccountForm } from "@/components/admin/transfer-account-form";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "รับโอนเงิน" };

type Slip = SlipRow & { payer: { id: string; full_name: string } | null };
const STATUS: Record<SlipRow["status"], { label: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
  submitted: { label: "รอตรวจ", tone: "yellow" },
  approved: { label: "ยืนยันแล้ว", tone: "green" },
  rejected: { label: "ส่งกลับ", tone: "red" },
  replaced: { label: "มีรูปใหม่แทน", tone: "neutral" },
  canceled: { label: "ปิดไปแล้ว", tone: "neutral" },
};
const REASONS = ["ยอดเงินไม่ตรง", "ยังไม่พบยอดเข้าบัญชี", "รูปไม่ชัด อ่านไม่ได้", "โอนเข้าบัญชีอื่น", "สลิปนี้เคยใช้แล้ว"];

/**
 * หลังบ้าน → รับโอนเงิน (README 6.63): slips waiting (oldest first) with what each pays for and the amount expected;
 * the admin checks the money came into the account, then approves (the purchase starts) or sends it back with a reason.
 * Below: the account people pay to, and the last slips checked.
 */
export default async function AdminTransfers({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db } = await requireAdmin();
  const cols = `${SLIP_COLUMNS}, payer:profiles!transfer_slips_payer_id_fkey(id, full_name)`;
  const [waitingRes, recentRes, account] = await Promise.all([
    db.from("transfer_slips").select(cols).eq("status", "submitted").order("created_at").limit(50),
    db.from("transfer_slips").select(cols).neq("status", "submitted").order("created_at", { ascending: false }).limit(30),
    getTransferAccount(db),
  ]);
  const fix = (rows: unknown[] | null) => (rows ?? []).map((r) => ({ ...(r as Slip), payer: one((r as { payer: unknown }).payer) })) as Slip[];
  const waiting = fix(waitingRes.data);
  const recent = fix(recentRes.data);
  const missing = !!waitingRes.error;

  // what each waiting slip pays for, its picture (short-lived link) and whether the same picture was sent before
  const targets = new Map<string, TransferTarget | null>(await Promise.all(waiting.map(async (s) => [s.target_id, await findTransferTarget(s.target_id, db)] as const)));
  const urls = new Map<string, string | null>(await Promise.all(waiting.map(async (s) => [s.id, (await db.storage.from("pay-slips").createSignedUrl(s.slip_path, 900)).data?.signedUrl ?? null] as const)));
  const shas = waiting.map((s) => s.slip_sha256).filter((x): x is string => !!x);
  const { data: sameRows } = shas.length ? await db.from("transfer_slips").select("id, slip_sha256, target_id, status").in("slip_sha256", shas) : { data: [] };
  const reused = (s: Slip) => (sameRows ?? []).some((r) => r.slip_sha256 === s.slip_sha256 && r.id !== s.id && r.target_id !== s.target_id && r.status !== "replaced");
  const total = waiting.reduce((a, s) => a + s.amount_satang, 0);
  const picture = qrPictureUrl(account?.qrPath ?? null);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="รับโอนเงิน" description={waiting.length ? `สลิปรอตรวจ ${waiting.length} ใบ รวม ${formatTHB(total)}` : "ไม่มีสลิปค้าง"} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {missing && <p role="alert" className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">ยังไม่ได้รัน SQL <code>20261218000000_bank_transfer.sql</code> ระบบโอนเงินจึงยังใช้ไม่ได้</p>}
      {activeProviderId() !== "transfer" && (
        <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">ตอนนี้ระบบรับเงินตั้งเป็น <b>{activeProviderId()}</b> ลูกค้าจะได้หน้าโอนเงินนี้เมื่อตั้ง <code>PAYMENT_PROVIDER=transfer</code> บนเซิร์ฟเวอร์</p>
      )}
      <p className="rounded-[10px] bg-surface-2 px-4 py-3 text-sm text-muted">
        ช่วงแรกรับเงินด้วยการโอนเข้าบัญชีหรือสแกน QR: เปิดแอปธนาคาร ดูว่ายอดเข้าตรงกับรายการ แล้วกด “ยืนยันรับเงิน” รายการจะเริ่มใช้ทันที (เหมือนจ่ายผ่าน gateway) สลิปที่ไม่ตรงให้ส่งกลับพร้อมเหตุผล ลูกค้าแนบใหม่ได้
      </p>

      {waiting.length === 0 ? (
        <EmptyState title="ไม่มีสลิปรอตรวจ" body="สลิปที่ลูกค้า เทรนเนอร์ หรือยิมส่งมา จะขึ้นที่นี่" />
      ) : (
        <ul className="flex flex-col gap-3">
          {waiting.map((s) => {
            const t = targets.get(s.target_id) ?? null;
            const url = urls.get(s.id) ?? null;
            const dup = reused(s);
            return (
              <li key={s.id} className="flex flex-col gap-4 rounded-[16px] border border-line bg-surface p-4 sm:flex-row">
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="shrink-0 self-start" aria-label="เปิดรูปสลิปขนาดเต็ม">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link to a private slip */}
                    <img src={url} alt={`สลิปของ ${s.payer?.full_name ?? "ผู้ใช้"}`} className="h-56 w-40 rounded-[12px] border border-line bg-surface-2 object-contain" />
                  </a>
                ) : <div className="grid h-56 w-40 shrink-0 place-items-center rounded-[12px] bg-surface-2 text-sm text-muted">เปิดรูปไม่ได้</div>}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{TRANSFER_KIND_LABEL[s.kind]}</Badge>
                    <span className="num text-sm text-muted">{t?.code}</span>
                    {dup && <Badge tone="red">รูปนี้เคยส่งกับรายการอื่น</Badge>}
                  </div>
                  <p className="text-[16px] font-semibold">{t?.title ?? "ไม่พบรายการ"}</p>
                  <p className="num text-[28px] leading-tight font-bold text-brand-ink">{formatTHB(s.amount_satang, { decimals: s.amount_satang % 100 !== 0 })}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                    <dt className="text-muted">ผู้โอน</dt><dd>{s.payer ? <Link href={`/admin/users/${s.payer.id}`} className="font-medium text-brand-ink underline-offset-4 hover:underline">{s.payer.full_name || "-"}</Link> : "-"}</dd>
                    <dt className="text-muted">ส่งสลิป</dt><dd>{formatDateTime(s.created_at)}</dd>
                    {s.transferred_at && <><dt className="text-muted">เวลาโอน</dt><dd>{formatDateTime(s.transferred_at)}</dd></>}
                    {s.note && <><dt className="text-muted">หมายเหตุ</dt><dd className="break-words">{s.note}</dd></>}
                  </dl>
                  {t && t.state !== "pending" && <p className="flex items-center gap-1.5 text-sm text-red"><TriangleAlert size={15} aria-hidden /> รายการนี้{t.state === "paid" ? "ชำระแล้ว" : "ถูกยกเลิกแล้ว"}</p>}
                  <div className="mt-1 flex flex-wrap items-start gap-2">
                    <form action={adminApproveTransfer}>
                      <input type="hidden" name="slip_id" value={s.id} />
                      <input type="hidden" name="back" value="/admin/transfers" />
                      <ConfirmButton message={`ยืนยันว่าเงิน ${formatTHB(s.amount_satang, { decimals: true })} เข้าบัญชีแล้ว? รายการจะเริ่มใช้ทันที`} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-green px-4 text-[15px] font-semibold text-on-accent hover:brightness-110">
                        <CheckCircle2 size={17} aria-hidden /> ยืนยันรับเงิน
                      </ConfirmButton>
                    </form>
                    <details className="group">
                      <summary className="inline-flex h-10 cursor-pointer list-none items-center rounded-full border border-line px-4 text-[15px] font-medium hover:bg-surface-2">ส่งกลับ…</summary>
                      <form action={adminRejectTransfer} className="mt-2 flex w-full max-w-md flex-col gap-2">
                        <input type="hidden" name="slip_id" value={s.id} />
                        <input type="hidden" name="back" value="/admin/transfers" />
                        <Input name="reason" required minLength={3} maxLength={300} list={`reasons-${s.id}`} placeholder="เหตุผลที่ผู้โอนจะเห็น" />
                        <datalist id={`reasons-${s.id}`}>{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
                        <button type="submit" className="self-start rounded-full bg-red px-4 py-2 text-sm font-semibold text-on-accent">ส่งกลับให้แนบใหม่</button>
                      </form>
                    </details>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Panel>
        <PanelHeader title="บัญชีรับเงิน" />
        <div className="flex flex-col gap-5 p-4 md:flex-row">
          {account ? (
            <div className="flex shrink-0 flex-col gap-1 md:w-60">
              {/* eslint-disable-next-line @next/next/no-img-element -- the account's own QR picture */}
              {picture ? <img src={picture} alt="คิวอาร์รับเงิน" className="w-44 rounded-[12px] border border-line" /> : <p className="text-sm text-muted">ไม่แสดง QR</p>}
              <p className="mt-2 text-sm text-muted">{account.bank}</p>
              <p className="num text-lg font-semibold">{formatAccountNo(account.accountNo)}</p>
              <p className="text-sm">{account.accountName}</p>
              <p className="mt-1 text-[13px] text-muted">{account.qrPayload ? "ลูกค้าได้ QR ที่มียอดเงินขึ้นให้เอง" : "ลูกค้าใส่ยอดเองตอนสแกน"}</p>
            </div>
          ) : null}
          <div className="min-w-0 flex-1">
            {account ? (
              <TransferAccountForm bank={account.bank} accountNo={account.accountNo} accountName={account.accountName} hasQr={!!account.qrPath} />
            ) : <p className="text-sm text-muted">รัน SQL ก่อน แล้วตั้งบัญชีได้ที่นี่</p>}
          </div>
        </div>
      </Panel>

      {recent.length > 0 && (
        <Panel>
          <PanelHeader title="ตรวจล่าสุด" />
          <ul className="divide-y divide-line">
            {recent.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[15px]">
                <span className="text-sm text-muted">{formatDateTime(s.reviewed_at ?? s.created_at)}</span>
                <span className="min-w-0 flex-1 truncate">{s.payer?.full_name ?? "-"} · {TRANSFER_KIND_LABEL[s.kind]}</span>
                <span className="num font-medium">{formatTHB(s.amount_satang, { decimals: s.amount_satang % 100 !== 0 })}</span>
                <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                {s.reject_reason && <span className="w-full text-sm text-muted">{s.reject_reason}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
