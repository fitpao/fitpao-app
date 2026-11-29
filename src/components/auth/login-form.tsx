"use client";

import { useActionState, useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { signIn } from "@/actions/auth";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import Link from "next/link";
import { Captcha } from "./captcha";

// FitPao 6.62: the approved sign-in look (icons in the fields, show/hide password, a lime key action).
// The form itself is unchanged: the same fields, `next`, captcha, error and server action (actions/auth.ts signIn).
export function LoginForm({ next, initialError }: { next?: string; initialError?: string }) {
  const [state, action] = useActionState(signIn, initialError ? { error: initialError } : undefined);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Label>
        อีเมล
        <span className="relative block">
          <Mail size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input name="email" type="email" autoComplete="email" placeholder="อีเมล / Email" required className="h-[52px] rounded-[16px] pl-12 shadow-[var(--shadow-card)]" />
        </span>
      </Label>
      <Label>
        รหัสผ่าน
        <span className="relative block">
          <LockKeyhole size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input name="password" type={show ? "text" : "password"} autoComplete="current-password" placeholder="รหัสผ่าน / Password" required className="h-[52px] rounded-[16px] pr-12 pl-12 shadow-[var(--shadow-card)]" />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
            aria-pressed={show}
            className="absolute top-1/2 right-1.5 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
          >
            {show ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
          </button>
        </span>
      </Label>
      <Link href="/forgot-password" className="-mt-2 self-end text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">ลืมรหัสผ่าน?</Link>
      <Captcha resetKey={state} />
      <FormError message={state?.error} />
      <SubmitButton variant="key" size="lg" pendingText="กำลังเข้าสู่ระบบ…" className="text-[17px]">
        เข้าสู่ระบบ / Log In <ArrowRight size={20} aria-hidden />
      </SubmitButton>
    </form>
  );
}
