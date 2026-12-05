import { submitClientForm } from "@/actions/paperwork";
import { inAppForm, signOnly } from "@/lib/client-forms";
import { SignatureView } from "@/components/sign/signature-view";
import { formatThaiDate, todayISO } from "@/lib/dates";
import type { FormRow } from "@/lib/paperwork-data";
import { FormFields, type FillCtx } from "@/components/forms/form-fields";
import { SignaturePad } from "@/components/sign/signature-pad";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export const ctxOf = (r: FormRow, cert = ""): FillCtx => ({ client: r.client?.full_name ?? "", trainer: r.trainer?.full_name ?? "", cert, date: formatThaiDate(todayISO(), "full"), phone: r.trainer?.phone ?? "" });

/** the form to fill in, then the e-signature (asked or optional), then send (README 6.67) */
export function FormFill({ row, onTrainerDevice = false, trainerSig }: { row: FormRow; onTrainerDevice?: boolean; trainerSig?: { strokes: string; signer_name: string; signed_at: string; device: string } | null }) {
  const f = inAppForm(row.form_key);
  if (!f) return <p className="text-muted">ไม่พบแบบฟอร์มนี้</p>;
  // nothing for the client to write (the trainer filled it): read, then sign (README 6.72)
  const only = signOnly(f), must = row.need_sign || only;
  return (
    <form action={submitClientForm} className="flex flex-col gap-5">
      <input type="hidden" name="form_id" value={row.id} />
      {row.note && <p className="rounded-[10px] bg-brand-soft px-4 py-3 text-[15px] text-brand-ink">ข้อความจากเทรนเนอร์: {row.note}</p>}
      {f.legal && <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-sm">อ่านให้ครบก่อนลงชื่อ ถ้าไม่เข้าใจข้อไหน ถามเทรนเนอร์ก่อนได้</p>}
      {only && <p className="rounded-[10px] bg-surface-2 px-4 py-2.5 text-sm">เทรนเนอร์กรอกให้แล้ว อ่านให้ครบ แล้วลงชื่อด้านล่าง</p>}
      <div className="rounded-[14px] border border-line bg-surface p-4 md:p-5"><FormFields form={f} answers={row.answers} ctx={ctxOf(row)} edit="client" /></div>
      {trainerSig && <div className="rounded-[14px] border border-line bg-surface p-4"><SignatureView sig={trainerSig} role="ผู้ฝึกสอน" /></div>}
      <section className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4 md:p-5">
        <h2 className="text-[17px] font-semibold">ลงชื่อ{must ? "" : " (ไม่บังคับ)"}</h2>
        <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อผู้ลงชื่อ<Input name="signer_name" defaultValue={row.client?.full_name ?? ""} maxLength={120} required={must} autoComplete="off" /></label>
        <SignaturePad required={must} label={onTrainerDevice ? "ลูกค้าเซ็นในกรอบ" : "เซ็นในกรอบ"} />
        <p className="text-xs text-muted">การลงชื่อนี้เป็นลายมือชื่ออิเล็กทรอนิกส์ เก็บคู่กับคำตอบ เทรนเนอร์และคุณดูย้อนหลังได้{onTrainerDevice ? " ลูกค้าจะได้รับแจ้งเตือนว่ากรอกบนเครื่องเทรนเนอร์" : ""}</p>
      </section>
      <SubmitButton size="lg" className="w-full sm:w-auto sm:self-end">{only ? "ลงชื่อและส่ง" : "ส่งแบบฟอร์ม"}</SubmitButton>
    </form>
  );
}
