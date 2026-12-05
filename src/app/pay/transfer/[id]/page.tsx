import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronDown, Clock3, Info, ShieldCheck, XCircle } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { findTransferTarget, getTransferAccount, qrPictureUrl, SLIP_COLUMNS, type SlipRow } from "@/lib/transfer-data";
import { formatAccountNo, qrWithAmount, TRANSFER_KIND_LABEL } from "@/lib/transfer";
import { cancelTransfer } from "@/actions/transfer";
import { Wordmark } from "@/components/brand";
import { QrSvg } from "@/components/onsite/qr";
import { ButtonLink } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { CopyValue, SaveQrButton, SlipForm } from "@/components/pay/transfer-ui";

export const metadata = { title: "โอนเงิน" };

/** shown open, or folded under a line the payer can open (after the slip is sent) */
function Fold({ open, title, children }: { open: boolean; title: string; children: React.ReactNode }) {
  if (open) return <>{children}</>;
  return (
    <details className="group rounded-[20px] border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-[15px] font-semibold text-brand-ink [&::-webkit-details-marker]:hidden">
        {title}<ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="[&>section]:rounded-t-none [&>section]:border-0 [&>section]:pt-1">{children}</div>
    </details>
  );
}

const ERRORS: Record<string, string> = {
  file: "รับไฟล์นี้ไม่ได้ แนบรูปสลิป (jpg, png, webp หรือ heic) ไม่เกิน 10 MB",
  save: "ส่งสลิปไม่สำเร็จ ลองอีกครั้ง",
  closed: "รายการนี้ไม่รอชำระแล้ว",
  waiting: "มีสลิปรอตรวจอยู่ ยกเลิกรายการไม่ได้ ถ้าโอนผิด ทักแอดมินในแชท",
};

/**
 * Pay one purchase by bank transfer or QR (README 6.63): the amount, the account, a QR with the amount filled in, and the
 * slip. The buyer comes here from the checkout (the transfer provider's "gateway page"), or from the purchase list.
 */
export default async function TransferPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; e?: string }> }) {
  const me = await getCurrentProfile();
  const { id } = await params;
  if (!me) redirect(`/login?next=${encodeURIComponent(`/pay/transfer/${id}`)}`);
  const db = createAdminClient();
  const target = await findTransferTarget(id, db);
  if (!target || target.ownerId !== me.id) notFound();
  const { sent, e } = await searchParams;

  const [account, slipsRes] = await Promise.all([
    getTransferAccount(db),
    db.from("transfer_slips").select(SLIP_COLUMNS).eq("target_id", id).order("created_at", { ascending: false }).limit(5),
  ]);
  const slips = (slipsRes.data ?? []) as SlipRow[];
  const waiting = slips.find((s) => s.status === "submitted") ?? null;
  const last = slips[0] ?? null;
  const rejected = !waiting && last?.status === "rejected" ? last : null;
  const shown = waiting ?? null;
  const slipUrl = shown ? (await db.storage.from("pay-slips").createSignedUrl(shown.slip_path, 600)).data?.signedUrl ?? null : null;

  const exact = target.amountSatang % 100 !== 0;
  const amount = formatTHB(target.amountSatang, { decimals: exact });
  const amountDigits = (target.amountSatang / 100).toFixed(2);
  const amountQr = account?.qrPayload ? qrWithAmount(account.qrPayload, target.amountSatang) : null;
  const picture = !amountQr ? qrPictureUrl(account?.qrPath ?? null) : null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-4 pt-4 pb-12">
      <header className="flex items-center justify-between">
        <Link href={target.back} className="inline-flex h-10 items-center gap-1.5 rounded-full pr-3 text-[15px] font-medium text-brand-ink">
          <ArrowLeft size={20} aria-hidden /> กลับ
        </Link>
        <Wordmark height={26} />
      </header>

      {/* what is being paid */}
      <section className="hero relative overflow-hidden rounded-[24px] px-5 pt-5 pb-6 text-white shadow-[0_18px_40px_-18px_rgba(76,29,149,.55)]">
        <p className="text-[13px] font-medium text-white/75">{TRANSFER_KIND_LABEL[target.kind]} · รหัส <span className="num tracking-wide">{target.code}</span></p>
        <h1 className="mt-1 text-[19px] leading-snug font-semibold">{target.title}</h1>
        <p className="mt-4 text-[13px] text-white/75">ยอดที่ต้องโอน</p>
        <p className="num text-[40px] leading-none font-bold tracking-tight">{amount}</p>
      </section>

      {sent && waiting && (
        <p role="status" className="flex items-start gap-2 rounded-[14px] bg-green-soft px-4 py-3 text-[15px] text-green">
          <CheckCircle2 size={20} className="mt-0.5 shrink-0" aria-hidden /> ส่งสลิปแล้ว ทีมงานจะตรวจและเปิดใช้ให้ (ปกติภายใน 1 วันทำการ) มีแจ้งเตือนเมื่อเสร็จ
        </p>
      )}
      {e && ERRORS[e] && <p role="alert" className="rounded-[14px] bg-red-soft px-4 py-3 text-[15px] text-red">{ERRORS[e]}</p>}

      {target.state === "paid" ? (
        <section className="flex flex-col items-center gap-3 rounded-[20px] border border-line bg-surface px-5 py-8 text-center">
          <CheckCircle2 size={44} className="text-green" aria-hidden />
          <p className="text-lg font-semibold">ชำระเรียบร้อยแล้ว</p>
          <p className="text-[15px] text-muted">ขอบคุณครับ รายการนี้เริ่มใช้ได้แล้ว</p>
          <ButtonLink href={target.back} variant="key" className="mt-2">ไปที่รายการของฉัน</ButtonLink>
        </section>
      ) : target.state === "closed" ? (
        <section className="flex flex-col items-center gap-3 rounded-[20px] border border-line bg-surface px-5 py-8 text-center">
          <XCircle size={44} className="text-muted" aria-hidden />
          <p className="text-lg font-semibold">รายการนี้ยกเลิกแล้ว</p>
          <p className="text-[15px] text-muted">ถ้ายังต้องการ เลือกซื้อใหม่ได้เลย</p>
          <ButtonLink href={target.back} variant="secondary" className="mt-2">กลับ</ButtonLink>
        </section>
      ) : !account ? (
        <p className="rounded-[14px] bg-yellow-soft px-4 py-3 text-[15px]">ยังไม่ได้ตั้งบัญชีรับเงิน กรุณาทักแอดมิน</p>
      ) : (
        <>
          {waiting && (
            <section className="flex gap-4 rounded-[20px] border border-line bg-surface p-4">
              {slipUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link to the payer's own slip
                <a href={slipUrl} target="_blank" rel="noreferrer" className="shrink-0"><img src={slipUrl} alt="สลิปที่ส่ง" className="h-28 w-20 rounded-[10px] border border-line bg-surface-2 object-cover" /></a>
              )}
              <div className="flex min-w-0 flex-col gap-1">
                <p className="flex items-center gap-1.5 font-semibold text-brand-ink"><Clock3 size={18} aria-hidden /> รอตรวจสลิป</p>
                <p className="text-sm text-muted">ส่งเมื่อ {formatDateTime(waiting.created_at)}</p>
                <p className="text-sm text-muted">ทีมงานตรวจยอดเข้าบัญชีแล้วจะเปิดใช้ให้ทันที มีแจ้งเตือนเมื่อเสร็จ</p>
              </div>
            </section>
          )}
          {rejected && (
            <section role="alert" className="flex gap-3 rounded-[16px] bg-red-soft px-4 py-3 text-[15px] text-red">
              <XCircle size={20} className="mt-0.5 shrink-0" aria-hidden />
              <div><p className="font-semibold">สลิปก่อนหน้ายังไม่ผ่าน</p><p>{rejected.reject_reason}</p></div>
            </section>
          )}

          {/* step 1: the money (folded away once a slip waits: it has been paid) */}
          <Fold open={!waiting} title="ดูเลขบัญชีและ QR อีกครั้ง">
          <section className="rounded-[20px] border border-line bg-surface p-5">
            <h2 className="flex items-center gap-2.5 text-[17px] font-semibold"><span className="grid size-7 place-items-center rounded-full bg-brand text-sm text-white">1</span> โอนเงิน</h2>
            {amountQr ? (
              <div className="mt-4 flex flex-col items-center gap-3 text-center">
                <QrSvg text={amountQr} label={`คิวอาร์พร้อมเพย์ ยอด ${amount}`} className="size-60 border border-line" />
                <p className="text-sm text-muted">สแกนด้วยแอปธนาคาร <b className="font-semibold text-ink">ยอด {amount} ขึ้นให้เอง</b></p>
                <SaveQrButton payload={amountQr} amountText={amountDigits} code={target.code} />
                <p className="text-[13px] text-muted">ใช้มือถือเครื่องนี้จ่าย: บันทึกรูป แล้วเปิดในแอปธนาคาร (สแกนจากรูปภาพ)</p>
              </div>
            ) : picture ? (
              <div className="mt-4 flex flex-col items-center gap-2 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- the account's own QR picture */}
                <img src={picture} alt="คิวอาร์รับเงิน" className="w-full max-w-[280px] rounded-[14px] border border-line" />
                <p className="text-sm text-muted">สแกนแล้วใส่ยอด <b className="font-semibold text-ink">{amount}</b></p>
              </div>
            ) : null}

            <div className="mt-4 divide-y divide-line rounded-[16px] bg-surface-2 px-4">
              <div className="py-3"><p className="text-[13px] text-muted">ธนาคาร</p><p className="text-[16px] font-semibold">{account.bank}</p></div>
              <CopyValue label="เลขบัญชี" value={formatAccountNo(account.accountNo)} copy={account.accountNo} />
              <div className="py-3"><p className="text-[13px] text-muted">ชื่อบัญชี</p><p className="text-[16px] font-semibold">{account.accountName}</p></div>
              <CopyValue label="ยอดโอน" value={amount} copy={amountDigits} big />
            </div>
            <p className="mt-3 flex items-start gap-2 text-[13px] text-muted">
              <Info size={16} className="mt-px shrink-0" aria-hidden /> โอนยอดให้ตรง{exact ? "ทั้งสตางค์" : ""} ตรวจชื่อบัญชีก่อนกดยืนยันในแอปธนาคาร
            </p>
          </section>
          </Fold>

          {/* step 2: the slip (a new one replaces the one waiting) */}
          <Fold open={!waiting} title="ส่งรูปผิด? แนบสลิปใหม่">
          <section className="rounded-[20px] border border-line bg-surface p-5">
            <h2 className="mb-4 flex items-center gap-2.5 text-[17px] font-semibold"><span className="grid size-7 place-items-center rounded-full bg-brand text-sm text-white">2</span> {waiting ? "แนบสลิปใหม่ (แทนรูปเดิม)" : "แนบสลิป"}</h2>
            <SlipForm userId={me.id} targetId={target.id} again={!!waiting || !!rejected} />
          </section>
          </Fold>

          <p className="flex items-start gap-2 px-1 text-[13px] text-muted">
            <ShieldCheck size={16} className="mt-px shrink-0 text-green" aria-hidden /> สลิปเก็บเป็นความลับ ทีมงานเท่านั้นที่เปิดดูได้ ใช้ตรวจการโอนเท่านั้น
          </p>

          {!waiting && (
            <form action={cancelTransfer} className="self-center">
              <input type="hidden" name="target_id" value={target.id} />
              <SubmitButton variant="ghost" size="sm" className="text-muted" pendingText="กำลังยกเลิก…">ยกเลิกรายการนี้</SubmitButton>
            </form>
          )}
        </>
      )}
    </main>
  );
}
