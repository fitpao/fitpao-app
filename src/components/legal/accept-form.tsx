"use client";

import { useActionState } from "react";
import { acceptLegal } from "@/actions/legal";
import { FormError } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export function AcceptForm({ next, label }: { next?: string; label: string }) {
  const [state, action] = useActionState(acceptLegal, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="flex items-start gap-2.5 text-[15px]">
        <input type="checkbox" name="accept" required className="mt-1 size-4" />
        <span>{label}</span>
      </label>
      <FormError message={state?.error} />
      <SubmitButton size="lg" pendingText="กำลังบันทึก…" className="self-start">ยอมรับและใช้งานต่อ</SubmitButton>
    </form>
  );
}
