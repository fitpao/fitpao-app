"use client";

import { useActionState } from "react";
import { updateProfile } from "@/actions/monitor";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

/** nameLocked: an approved trainer's name changes on โปรไฟล์ของฉัน (with the admin's OK); it is sent as it is */
export function ProfileForm({ name, phone, nameLocked = false }: { name: string; phone: string | null; nameLocked?: boolean }) {
  const [state, action] = useActionState(updateProfile, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Label hint={nameLocked ? <>เปลี่ยนชื่อได้ที่ <a href="/trainer/profile" className="font-medium text-brand-ink">โปรไฟล์ของฉัน</a> (รอแอดมินอนุมัติ)</> : undefined}>
          ชื่อที่แสดง<Input name="full_name" defaultValue={name} maxLength={80} required readOnly={nameLocked} className={nameLocked ? "bg-surface-2 text-muted" : ""} />
        </Label>
        <Label>เบอร์โทร<Input name="phone" type="tel" defaultValue={phone ?? ""} maxLength={20} /></Label>
      </div>
      <FormError message={state && !state.ok ? state.error : null} />
      {state?.ok && <p role="status" className="text-sm text-green">บันทึกแล้ว</p>}
      <SubmitButton size="sm" className="self-start">บันทึก</SubmitButton>
    </form>
  );
}
