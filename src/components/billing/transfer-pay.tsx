import { CheckCircle2, Clock, Landmark, XCircle } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatTHB } from "@/lib/format";
import { transferAccount, transferCode, type TransferKind } from "@/lib/payments/transfer";
import { ButtonLink } from "@/components/ui/button";
import { CopyValue, SlipForm } from "./slip-form";

const MSG: Record<string, { tone: "ok" | "err"; text: string }> = {
  sent: { tone: "ok", text: "ส่งสลิปแล้ว แอดมินจะตรวจยอดและเปิดใช้งานให้ ระบบจะแจ้งเตือนเมื่อยืนยันแล้ว" },
  closed: { tone: "err", text: "รายการนี้ปิดไปแล้ว (ชำระแล้วหรือยกเลิก)" },
  noslip: { tone: "err", text: "แนบรูปสลิปก่อนกดแจ้งโอน" },
  error: { tone: "err", text: "ส่งไม่สำเร็จ ลองใหม่อีกครั้ง" },
};

interface Props {
  kind: TransferKind;
  refId: string;
  payerId: string;
  amountSatang: number;
  /** what is being bought, e.g. "แพ็กเกจ Pro 1 เดือน" */
  title: string;
  /** the order still waits for money */
  open: boolean;
  /** the order was paid (vs canceled / expired) */
  paid: boolean;
  /** where to go once it is paid */
  doneHref: string;
  doneLabel: string;
  msg?: string;
}

/**
 * Launch payment (Max, 2026-11): the buyer transfers to the company account or scans the PromptPay QR, then sends the
 * slip; an admin checks the bank app and confirms on หลังบ้าน → การชำระเงิน, which runs the same activation as a
 * gateway webhook. Beam comes in the next phase (PAYMENT_PROVIDER=beam) without changing these orders.
 */
export async function TransferPay(p: Props) {
  const acc = transferAccount();
  const code = transferCode(p.refId);
  const { data: report } = await createAdminClient()
    .from("transfer_reports")
    .select("status, review_note, created_at")
    .eq("kind", p.kind)
    .eq("ref_id", p.refId)
    .maybeSingle();
  const msg = p.msg ? MSG[p.msg] : undefined;
  const digits = acc.number.replace(/\D/g, "");
  const baht = (p.amountSatang / 100).toFixed(2);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      {msg && (
        <p role={msg.tone === "err" ? "alert" : "status"} className={`rounded-xl px-4 py-2.5 text-sm ${msg.tone === "ok" ? "bg-green-soft text-green" : "bg-red-soft text-red"}`}>
          {msg.text}
        </p>
      )}

      <section className="rounded-[18px] border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
        <p className="text-sm text-muted">ยอดที่ต้องโอน</p>
        <div className="flex items-end justify-between gap-3">
          <p className="num text-4xl font-bold">{formatTHB(p.amountSatang, { decimals: true })}</p>
          {p.open && <CopyValue value={baht} label="ยอดเงิน" />}
        </div>
        <p className="mt-1 text-[15px]">{p.title}</p>
        <p className="mt-1 text-sm text-muted">
          เลขอ้างอิง <span className="num font-semibold text-ink">{code}</span>
        </p>
      </section>

      {!p.open ? (
        <section className="flex flex-col items-center gap-3 rounded-[18px] border border-line bg-surface p-6 text-center">
          {p.paid ? <CheckCircle2 size={40} className="text-green" aria-hidden /> : <XCircle size={40} className="text-muted" aria-hidden />}
          <p className="text-lg font-semibold">{p.paid ? "ชำระเงินเรียบร้อย เปิดใช้งานแล้ว" : "รายการนี้ปิดแล้ว"}</p>
          <ButtonLink href={p.doneHref} variant={p.paid ? "key" : "secondary"} className="w-full">{p.doneLabel}</ButtonLink>
        </section>
      ) : report?.status === "waiting" ? (
        <section className="flex flex-col items-center gap-3 rounded-[18px] border border-line bg-surface p-6 text-center">
          <Clock size={40} className="text-brand" aria-hidden />
          <p className="text-lg font-semibold">ได้รับสลิปแล้ว กำลังตรวจยอด</p>
          <p className="text-sm text-muted">แอดมินจะยืนยัน{acc.within} เมื่อยืนยันแล้วระบบจะเปิดใช้งานและแจ้งเตือนให้ทันที</p>
          <details className="w-full text-left text-sm">
            <summary className="cursor-pointer py-2 text-center text-brand-ink">ส่งสลิปใหม่ (ถ้าแนบผิด)</summary>
            <div className="pt-2"><SlipForm userId={p.payerId} kind={p.kind} refId={p.refId} /></div>
          </details>
        </section>
      ) : (
        <>
          {report?.status === "rejected" && (
            <p role="alert" className="rounded-xl bg-red-soft px-4 py-3 text-sm text-red">
              <span className="font-semibold">ยังยืนยันการโอนไม่ได้:</span> {report.review_note ?? "กรุณาส่งสลิปใหม่"}
            </p>
          )}
          <section className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
            <h2 className="font-semibold">1. โอนเงินหรือสแกน QR</h2>
            <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-2xl border border-line bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- TRANSFER_QR_IMAGE may point anywhere; a plain image keeps it simple */}
              <img src={acc.qr} alt="QR พร้อมเพย์สำหรับโอนเงิน" width={720} height={1048} className="h-auto w-full" />
            </div>
            <p className="text-center text-xs text-muted">สแกนด้วยแอปธนาคารใดก็ได้ แล้วใส่ยอด {formatTHB(p.amountSatang, { decimals: true })} ให้ตรง</p>
            <div className="flex items-center gap-3 rounded-xl bg-surface-2/60 p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-green-soft text-green"><Landmark size={20} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">{acc.bank}</p>
                <p className="num text-lg font-semibold tracking-wide">{acc.number}</p>
                <p className="text-sm leading-snug">{acc.name}</p>
              </div>
              <CopyValue value={digits} label="เลขบัญชี" />
            </div>
          </section>
          <section className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
            <h2 className="font-semibold">2. แนบสลิปแล้วกดแจ้งโอน</h2>
            <SlipForm userId={p.payerId} kind={p.kind} refId={p.refId} />
            <p className="text-xs text-muted">แอดมินตรวจยอดแล้วเปิดใช้งาน{acc.within} ไม่มีการตัดเงินอัตโนมัติ</p>
          </section>
        </>
      )}
    </div>
  );
}
