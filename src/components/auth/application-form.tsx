"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { saveTrainerApplication } from "@/actions/application";
import { BANK_LABEL } from "@/lib/banks";
import { CertRows, DocField, type CertRow, type DocValue } from "@/components/coach/doc-field";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export interface ApplicationDraft {
  experience_years: number | null;
  specialties: string | null;
  social_url: string | null;
  about: string | null;
  phone: string | null;
  legal_name: string | null;
  certs: CertRow[];
  photo: DocValue | null;
  idCard: DocValue | null;
  selfie: DocValue | null;
  /** the payout account already sent (the number itself is never shown again) */
  bank: { bank_code: string; account_last4: string; holder_name: string; book: DocValue | null } | null;
}

const Section = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => (
  <fieldset className="flex flex-col gap-4 border-t border-line pt-4 first:border-t-0 first:pt-0">
    <legend className="contents"><span className="text-base font-semibold">{title}</span></legend>
    {note && <p className="-mt-2 text-sm text-muted">{note}</p>}
    {children}
  </fieldset>
);

export function ApplicationForm({ userId, name, draft, sent }: { userId: string; name: string; draft: ApplicationDraft; sent: boolean }) {
  const [state, action] = useActionState(saveTrainerApplication, undefined);
  return (
    <form action={action} className="flex flex-col gap-6">
      <Section title="ใบรับรองและประสบการณ์" note="แนบไฟล์ทุกใบ (รูปถ่ายหรือ PDF ไม่เกิน 5 MB) เพิ่มได้ถึง 10 ใบ ลูกค้าเห็นชื่อใบรับรองที่ตรวจแล้ว ไม่เห็นไฟล์">
        <CertRows userId={userId} initial={draft.certs} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Label>
            ประสบการณ์เป็นโค้ช (ปี)
            <Input name="experience_years" type="number" inputMode="numeric" min={0} max={60} defaultValue={draft.experience_years ?? ""} required className="num" />
          </Label>
          <Label hint="ผู้ดูแลใช้ติดต่อกลับ">
            เบอร์โทร
            <Input name="phone" type="tel" autoComplete="tel" defaultValue={draft.phone ?? ""} maxLength={20} required className="num" />
          </Label>
        </div>
        <Label hint="คั่นด้วยจุลภาค เช่น ลดไขมัน, เพาะกาย, ฟื้นฟูหลังบาดเจ็บ">
          ความเชี่ยวชาญ
          <Input name="specialties" defaultValue={draft.specialties ?? ""} maxLength={300} />
        </Label>
        <Label hint="Instagram, Facebook หรือเว็บไซต์ที่มีผลงาน">
          ลิงก์โปรไฟล์
          <Input name="social_url" type="url" inputMode="url" placeholder="https://" defaultValue={draft.social_url ?? ""} maxLength={300} />
        </Label>
        <Label hint="ลูกค้าเห็นข้อความนี้ในหน้าโค้ชของคุณ">
          แนะนำตัวสั้น ๆ
          <Textarea name="about" defaultValue={draft.about ?? ""} maxLength={1000} rows={4} />
        </Label>
      </Section>

      <Section title="รูปโปรไฟล์" note="ลูกค้าเห็นรูปนี้คู่กับชื่อ ใช้รูปหน้าตรง เห็นหน้าชัด">
        <DocField userId={userId} name="photo_path" label="รูปโปรไฟล์" allow="image" round maxSide={1000} initial={draft.photo} hint="รูปหน้าตรง แสงพอ ไม่ใส่แว่นดำ" />
      </Section>

      <Section title="ยืนยันตัวตน" note="ใช้ตรวจว่าเป็นคุณจริง ลูกค้าไม่เห็น แอดมินเปิดดูได้และทุกครั้งที่เปิดถูกบันทึก เมื่อตรวจเสร็จไฟล์บัตรและเซลฟี่จะถูกลบ">
        <Label hint={`ตรงกับชื่อบัญชีธนาคาร${name ? ` (ชื่อในแอป: ${name})` : ""}`}>
          ชื่อ-นามสกุลตามบัตรประชาชน
          <Input name="legal_name" defaultValue={draft.legal_name ?? name} maxLength={120} required />
        </Label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DocField userId={userId} name="id_card_path" label="รูปบัตรประชาชน" allow="image" initial={draft.idCard} hint="ด้านหน้า เห็นชื่อและรูปชัด (ปิดเลขบัตรบางส่วนได้)" />
          <DocField userId={userId} name="id_selfie_path" label="รูปถ่ายถือคู่บัตรประชาชน" allow="image" initial={draft.selfie} hint="เห็นหน้าคุณและบัตรในรูปเดียว" />
        </div>
      </Section>

      <Section title="บัญชีรับเงิน" note="เงินจากลูกค้าโอนเข้าบัญชีนี้ ชื่อบัญชีต้องตรงกับบัตรประชาชน แอดมินเทียบกับหน้าสมุดบัญชีก่อนอนุมัติ">
        {draft.bank && (
          <p className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm">
            <Lock size={14} aria-hidden /> ส่งแล้ว: {BANK_LABEL[draft.bank.bank_code] ?? draft.bank.bank_code} •••• {draft.bank.account_last4} · {draft.bank.holder_name} — พิมพ์เลขบัญชีใหม่เฉพาะเมื่อต้องการเปลี่ยน
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Label>
            ธนาคาร
            <Select name="bank_code" defaultValue={draft.bank?.bank_code ?? "kbank"}>
              {Object.entries(BANK_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Label>
          <Label>
            เลขบัญชี
            <Input name="account_number" inputMode="numeric" autoComplete="off" placeholder={draft.bank ? `•••• ${draft.bank.account_last4}` : "10–12 หลัก"} maxLength={16} required={!draft.bank} className="num tracking-wider" />
          </Label>
          <Label>
            ชื่อบัญชี
            <Input name="holder_name" defaultValue={draft.bank?.holder_name ?? draft.legal_name ?? name} maxLength={80} required />
          </Label>
          <label className="flex items-start gap-2.5 self-end rounded-md bg-surface-2 px-3 py-2.5 text-sm">
            <input type="checkbox" name="confirm" className="mt-0.5 size-4" defaultChecked={!!draft.bank} /> ยืนยันว่าเป็นบัญชีของฉันเอง
          </label>
        </div>
        <DocField userId={userId} name="bank_book_path" label="รูปหน้าสมุดบัญชี" allow="image" initial={draft.bank?.book ?? null} hint="หน้าแรกที่เห็นชื่อและเลขบัญชี หรือภาพหน้าจอแอปธนาคาร" />
      </Section>

      <FormError message={state?.error} />
      {state?.ok && <p role="status" className="rounded-md bg-green-soft px-3 py-2 text-sm text-green">ส่งใบสมัครแล้ว ผู้ดูแลจะตรวจและติดต่อกลับ</p>}
      <SubmitButton className="self-start" pendingText="กำลังส่ง…">{sent ? "อัปเดตใบสมัคร" : "ส่งใบสมัคร"}</SubmitButton>
    </form>
  );
}
