"use client";

import { useActionState } from "react";
import { requestPasswordReset, updatePassword } from "@/actions/auth";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Captcha } from "./captcha";

export function ForgotPasswordForm({ initialError }: { initialError?: string }) {
  const [state, action] = useActionState(requestPasswordReset, initialError ? { error: initialError } : undefined);
  if (state?.message) {
    return (
      <div role="status" className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-5">
        <h2 className="text-lg font-semibold">เช็คอีเมลของคุณ</h2>
        <p className="mt-2 text-[15px] text-muted">{state.message}</p>
        <p className="mt-2 text-sm text-muted">ไม่เห็นอีเมล ลองดูในโฟลเดอร์สแปม หรือขอใหม่ได้หลังผ่านไป 1 นาที</p>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <Label>
        อีเมลที่ใช้สมัคร
        <Input name="email" type="email" autoComplete="email" required />
      </Label>
      <Captcha resetKey={state} />
      <FormError message={state?.error} />
      <SubmitButton variant="key" size="lg" pendingText="กำลังส่ง…">ส่งลิงก์ตั้งรหัสใหม่</SubmitButton>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action] = useActionState(updatePassword, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Label hint="อย่างน้อย 8 ตัวอักษร">
        รหัสผ่านใหม่
        <Input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      </Label>
      <Label>
        พิมพ์รหัสผ่านใหม่อีกครั้ง
        <Input name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      </Label>
      <FormError message={state?.error} />
      <SubmitButton variant="key" size="lg" pendingText="กำลังบันทึก…">บันทึกรหัสผ่านใหม่</SubmitButton>
    </form>
  );
}
