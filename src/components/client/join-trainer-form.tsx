"use client";

import { useActionState } from "react";
import { joinTrainer } from "@/actions/auth";
import { FormError, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export function JoinTrainerForm() {
  const [state, action] = useActionState(joinTrainer, undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input
          name="code"
          placeholder="เช่น K7M2QX"
          aria-label="รหัสเชิญ"
          autoCapitalize="characters"
          className="num min-w-0 flex-1 uppercase tracking-[0.2em]"
          maxLength={12}
          required
        />
        <SubmitButton pendingText="กำลังเชื่อม…" className="shrink-0 whitespace-nowrap">เชื่อมกับโค้ช</SubmitButton>
      </div>
      <FormError message={state?.error} />
    </form>
  );
}
