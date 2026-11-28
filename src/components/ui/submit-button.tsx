"use client";

import { useFormStatus } from "react-dom";
import { Button } from "./button";
import type { ComponentProps } from "react";

/** ปุ่ม submit ที่ disable ตัวเองระหว่างส่งฟอร์ม (ใช้กับ <form action={serverAction}>) */
export function SubmitButton({
  children,
  pendingText,
  ...props
}: ComponentProps<typeof Button> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending} {...props}>
      {pending ? (pendingText ?? "กำลังบันทึก…") : children}
    </Button>
  );
}
