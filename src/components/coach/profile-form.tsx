"use client";

import { useActionState } from "react";
import { requestProfileChange } from "@/actions/coach";
import { CertRows, DocField, type CertRow } from "@/components/coach/doc-field";
import { FormError, Input, Label } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export interface ProfileDraft {
  name: string; headline: string; about: string; years: number | null; specialties: string; url: string; certs: CertRow[]; photoUrl: string | null;
}

/** ask for a change: everything is filled in from the page as it is; only what differs is sent to the admin */
export function ProfileForm({ userId, draft, waiting }: { userId: string; draft: ProfileDraft; waiting: boolean }) {
  const [state, action] = useActionState(requestProfileChange, null);
  return (
    <form action={action} className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
        <div className="sm:w-72">
          <DocField userId={userId} name="photo_path" label="รูปโปรไฟล์ใหม่" allow="image" round maxSide={1000} hint={draft.photoUrl ? "ไม่แนบ = ใช้รูปเดิม" : "รูปหน้าตรง เห็นหน้าชัด"} />
        </div>
        <Label hint="ชื่อบนหน้าโค้ช นามบัตร และที่ลูกค้าเห็นในแอป">
          ชื่อที่แสดง
          <Input name="name" defaultValue={draft.name} maxLength={80} required />
        </Label>
      </div>
      <Label hint="Instagram, Facebook หรือเว็บไซต์">
        ลิงก์ผลงาน
        <Input name="social_url" type="url" inputMode="url" placeholder="https://" defaultValue={draft.url} maxLength={300} />
      </Label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">ใบรับรอง</span>
        <span className="text-xs text-muted">ใบที่ตรวจแล้วคงเดิม ใบใหม่หรือเปลี่ยนชื่อต้องแนบไฟล์ (รูปหรือ PDF ไม่เกิน 5 MB)</span>
        <CertRows userId={userId} initial={draft.certs} requireFiles={false} />
      </div>
      <FormError message={state && !state.ok ? state.error : undefined} />
      {state?.ok && <p role="status" className="rounded-md bg-green-soft px-3 py-2 text-sm text-green">ส่งคำขอแล้ว หน้าโค้ชจะเปลี่ยนเมื่อแอดมินอนุมัติ</p>}
      <SubmitButton className="self-start" pendingText="กำลังส่ง…">{waiting ? "ส่งคำขอใหม่แทนอันเดิม" : "ส่งให้แอดมินอนุมัติ"}</SubmitButton>
    </form>
  );
}
