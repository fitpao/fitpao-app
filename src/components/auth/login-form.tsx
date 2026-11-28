"use client";

import { useActionState } from "react";
import { signIn } from "@/actions/auth";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import Link from "next/link";
import { Captcha } from "./captcha";

export function LoginForm({ next, initialError }: { next?: string; initialError?: string }) {
  const [state, action] = useActionState(signIn, initialError ? { error: initialError } : undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Label>
        อีเมล
        <Input name="email" type="email" autoComplete="email" required />
      </Label>
      <Label>
        รหัสผ่าน
        <Input name="password" type="password" autoComplete="current-password" required />
      </Label>
      <Link href="/forgot-password" className="-mt-2 self-end text-sm font-medium text-brand-ink underline-offset-4 hover:underline">ลืมรหัสผ่าน?</Link>
      <Captcha resetKey={state} />
      <FormError message={state?.error} />
      <SubmitButton size="lg" pendingText="กำลังเข้าสู่ระบบ…">
        เข้าสู่ระบบ
      </SubmitButton>
    </form>
  );
}
