"use client";

import { useActionState } from "react";
import { requestPayout, saveBankAccount } from "@/actions/earnings";
import { formatTHB } from "@/lib/format";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormError, Input, Label, Select } from "@/components/ui/field";
import { DocField } from "@/components/coach/doc-field";

export { BANK_LABEL } from "@/lib/banks";
import { BANK_LABEL } from "@/lib/banks";

/** a new payout account waits for the admin, who compares it with the bank book page */
export function BankForm({ userId, current }: { userId: string; current: { bank_code: string; holder_name: string } | null }) {
  const [state, action] = useActionState(saveBankAccount, null);
  return (
    <form action={action} className="grid gap-3 p-4 sm:grid-cols-2" data-tour="bank">
      <Label>
        ธนาคาร
        <Select name="bank_code" defaultValue={current?.bank_code ?? "kbank"}>
          {Object.entries(BANK_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Label>
      <Label>
        เลขบัญชี
        <Input name="account_number" inputMode="numeric" autoComplete="off" placeholder="10–12 หลัก" maxLength={16} required className="num tracking-wider" />
      </Label>
      <Label hint="ต้องตรงกับชื่อเทรนเนอร์ที่ยืนยันตัวตนไว้">
        ชื่อบัญชี
        <Input name="holder_name" defaultValue={current?.holder_name ?? ""} maxLength={80} required />
      </Label>
      <label className="flex items-start gap-2.5 self-end rounded-md bg-surface-2 px-3 py-2.5 text-sm">
        <input type="checkbox" name="confirm" className="mt-0.5 size-4" /> ยืนยันว่าเป็นบัญชีของฉันเอง
      </label>
      <div className="sm:col-span-2">
        <DocField userId={userId} name="bank_book_path" label="รูปหน้าสมุดบัญชี" allow="image" hint="หน้าที่เห็นชื่อและเลขบัญชี หรือภาพหน้าจอแอปธนาคาร · ลบเมื่อแอดมินตรวจเสร็จ" />
      </div>
      <p className="text-xs text-muted sm:col-span-2">เลขบัญชีเต็มเก็บแบบเข้ารหัสสำหรับการโอนเท่านั้น หน้าจอแสดงแค่ 4 หลักท้าย · บัญชีใหม่ใช้ได้เมื่อแอดมินอนุมัติ ระหว่างนี้ถอนเข้าบัญชีเดิม</p>
      {state && !state.ok && <div className="sm:col-span-2"><FormError message={state.error} /></div>}
      {state?.ok && <p role="status" className="text-sm text-green sm:col-span-2">ส่งให้แอดมินตรวจแล้ว ปกติไม่เกิน 1 วันทำการ</p>}
      <div className="sm:col-span-2"><SubmitButton>ส่งให้แอดมินตรวจ</SubmitButton></div>
    </form>
  );
}

export function WithdrawForm({ available, minSatang }: { available: number; minSatang: number }) {
  const [state, action] = useActionState(requestPayout, null);
  const all = (available / 100).toFixed(2).replace(/\.00$/, "");
  return (
    <form action={action} className="flex flex-col gap-3 p-4">
      <Label hint={`ถอนได้ ${formatTHB(available, { decimals: true })} · ขั้นต่ำ ${formatTHB(minSatang)} · ไม่มีค่าธรรมเนียมถอน`}>
        จำนวนเงิน (บาท)
        <Input name="amount" inputMode="decimal" defaultValue={available >= minSatang ? all : ""} maxLength={14} required className="num text-lg" />
      </Label>
      {state && !state.ok && <FormError message={state.error} />}
      {state?.ok && <p role="status" className="text-sm text-green">ส่งคำขอถอนแล้ว เงินเข้าภายใน 1 วันทำการ</p>}
      <SubmitButton disabled={available < minSatang}>ยืนยันถอนเงิน</SubmitButton>
    </form>
  );
}
