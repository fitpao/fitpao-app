"use client";

import { useState } from "react";
import { Printer, Send } from "lucide-react";
import { sendClientForm } from "@/actions/paperwork";
import { asksClientSign, signOnly, slots, trainerSigns } from "@/lib/client-forms";
import { FormFields } from "@/components/forms/form-fields";
import { SignaturePad } from "@/components/sign/signature-pad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { formOf, type FormDef } from "@/lib/tool-forms";
import { Paper, type Ctx } from "./paper";

/**
 * One client picker for the whole page (README 6.71): it puts the client's name on the paper, and the same client
 * gets the form in their app when the trainer sends it. Sending is optional; printing stays as before.
 */
export function PrintForm({ formKey, base, clients, send }: { formKey: string; base: Omit<Ctx, "client">; clients: { id: string; name: string }[]; send?: FormDef | null }) {
  const [cid, setCid] = useState("");
  const f = formOf(formKey);
  if (!f) return null;
  const c: Ctx = { ...base, client: clients.find((x) => x.id === cid)?.name ?? "" };
  return (
    <>
      <form action={sendClientForm} className="no-print flex flex-col gap-3 rounded-[12px] border border-line bg-surface p-3 md:p-4">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
          ลูกค้า
          <select name="client_id" value={cid} onChange={(e) => setCid(e.target.value)} className="h-10 min-w-0 rounded-md border border-line bg-surface px-3 text-[15px]">
            <option value="">{send ? "เลือกลูกค้า" : "ไม่ระบุ (เว้นว่างไว้เขียนเอง)"}</option>
            {clients.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        {send && (
          <>
            <input type="hidden" name="form_key" value={send.key} />
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">ข้อความถึงลูกค้า (ไม่บังคับ)<Input name="note" maxLength={300} placeholder="เช่น กรอกก่อนนัดแรกนะครับ" /></label>
            {slots(send, "trainer").length > 0 && (
              <div className="flex flex-col gap-2 rounded-[12px] bg-surface-2 p-3">
                <p className="text-sm font-semibold">ส่วนที่คุณกรอกก่อนส่ง</p>
                <FormFields form={send} ctx={c} edit="trainer" only="trainer" />
              </div>
            )}
            {trainerSigns(send) && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold">ลงชื่อผู้ฝึกสอน ({base.trainer})</p>
                <SignaturePad name="trainer_strokes" required label="เซ็นในกรอบ" />
              </div>
            )}
            {signOnly(send)
              ? <p className="text-sm text-muted">ไม่มีช่องให้ลูกค้ากรอก ลูกค้าอ่านแล้วลงชื่ออย่างเดียว</p>
              : <label className="inline-flex items-center gap-2 text-[15px]"><input type="checkbox" name="need_sign" defaultChecked={asksClientSign(send)} className="size-4 accent-[var(--brand)]" /> ขอให้ลูกค้าลงชื่อ (e-sign)</label>}
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {send && <SubmitButton disabled={!cid} className="flex-1"><Send size={18} aria-hidden /> ส่งให้ลูกค้ากรอกในแอป</SubmitButton>}
          <Button type="button" variant={send ? "secondary" : "primary"} onClick={() => window.print()} className={send ? "" : "flex-1"}><Printer size={18} aria-hidden /> พิมพ์ / PDF</Button>
        </div>
        <p className="text-xs text-muted">{send ? "ส่งแล้วลูกค้าได้แจ้งเตือนที่กระดิ่งในแอป กรอกและลงชื่อได้เลย คำตอบดูได้ที่ “แบบฟอร์มที่ส่ง” · หรือพิมพ์ให้กรอกบนกระดาษ" : "มือถือ: กดพิมพ์ แล้วเลือก “บันทึกเป็น PDF” เพื่อส่งทาง LINE หรืออีเมล"}</p>
        {send && clients.length === 0 && <p className="text-sm text-muted">ยังไม่มีลูกค้าที่ส่งให้ได้ (ลูกค้าออนไลน์ หรือลูกค้าที่ซื้อแพ็กเทรนที่ยิม)</p>}
      </form>
      <Paper f={f} c={c} />
    </>
  );
}
