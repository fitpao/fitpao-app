"use client";

import { useActionState, useState } from "react";
import { Dumbbell, Users } from "lucide-react";
import { signUp } from "@/actions/auth";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ReactNode } from "react";
import type { LegalKind } from "@/lib/legal";
import type { UserRole } from "@/types/db";
import { Captcha } from "./captcha";
import { SignupDocs } from "./signup-docs";

const ROLES: { value: UserRole; title: string; body: string; Icon: typeof Users }[] = [
  { value: "client", title: "ลูกค้า", body: "รับโปรแกรมและแผนอาหารจากโค้ช", Icon: Dumbbell },
  { value: "trainer", title: "เทรนเนอร์", body: "สร้างโปรแกรมและดูแลลูกค้าออนไลน์", Icon: Users },
];

export function RegisterForm({ defaultCode, texts }: { defaultCode?: string; texts: Partial<Record<LegalKind, ReactNode>> }) {
  const [state, action] = useActionState(signUp, undefined);
  const [role, setRole] = useState<UserRole>("client");

  if (state?.message) {
    return (
      <div className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-5">
        <h2 className="text-lg font-semibold">เช็คอีเมลของคุณ</h2>
        <p className="mt-2 text-[15px] text-muted">{state.message}</p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      {/* React resets the form after a failed submit; the radios would fall back to "client" while the screen
          (and its documents) still show the chosen role, so the role is sent from state instead (6.62 fix). */}
      <input type="hidden" name="role" value={role} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">สมัครในฐานะ</legend>
        <div className="grid grid-cols-2 gap-2">
          {ROLES.map(({ value, title, body, Icon }) => (
            <label
              key={value}
              className={`cursor-pointer rounded-[16px] border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ${
                role === value ? "border-brand bg-brand-soft" : "border-line bg-surface hover:bg-surface-2"
              }`}
            >
              <input
                type="radio"
                name="role_pick"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="sr-only"
              />
              <Icon size={20} className={role === value ? "text-brand-ink" : "text-muted"} aria-hidden />
              <span className="mt-2 block font-display font-semibold">{title}</span>
              <span className="block text-xs leading-snug text-muted">{body}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Label>
        ชื่อ-นามสกุล
        <Input name="full_name" autoComplete="name" maxLength={80} required />
      </Label>
      <Label>
        อีเมล
        <Input name="email" type="email" autoComplete="email" required />
      </Label>
      <Label hint="อย่างน้อย 8 ตัวอักษร">
        รหัสผ่าน
        <Input name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Label>
      {role === "trainer" && (
        <p className="rounded-[16px] bg-surface-2 px-3 py-2.5 text-sm text-muted">
          บัญชีเทรนเนอร์ต้องรอผู้ดูแลอนุมัติก่อนรับลูกค้า หลังสมัครกรอกใบสมัครสั้น ๆ (ใบรับรอง ประสบการณ์) ได้ทันที
        </p>
      )}
      {role === "client" && (
        <Label hint="ขอรหัส 6 ตัวจากเทรนเนอร์ของคุณ เว้นว่างไว้แล้วกรอกทีหลังได้">
          รหัสเชิญจากเทรนเนอร์
          <Input
            name="invite_code"
            defaultValue={defaultCode}
            autoCapitalize="characters"
            className="num uppercase tracking-[0.2em]"
            maxLength={12}
          />
        </Label>
      )}
      <SignupDocs role={role} texts={texts} />
      <Captcha resetKey={state} />
      <FormError message={state?.error} />
      <SubmitButton variant="key" size="lg" pendingText="กำลังสร้างบัญชี…">
        สร้างบัญชี
      </SubmitButton>
    </form>
  );
}
