"use client";

import { useState } from "react";
import { uploadToBucket } from "@/lib/upload";
import { submitIdCheck } from "@/actions/onsite";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";

/**
 * The ID card photo and a selfie holding it go straight from the browser to the private kyc-docs bucket
 * (kyc-docs/{trainer}/…, only this trainer and the admin's server can open them); then the form sends the paths.
 */
export function IdUpload({ userId, name }: { userId: string; name: string }) {
  const [files, setFiles] = useState<{ card?: File; selfie?: File }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = (k: "card" | "selfie") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && f.size > 10 * 1024 * 1024) return setErr("รูปใหญ่เกิน 10 MB");
    setErr("");
    setFiles((x) => ({ ...x, [k]: f }));
  };
  return (
    <form
      action={async (fd) => {
        if (!files.card || !files.selfie) return setErr("แนบรูปให้ครบ 2 รูป");
        setBusy(true);
        const ext = (f: File) => (f.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
        let paths: string[];
        try {
          paths = [await uploadToBucket("kyc-docs", userId, files.card, ext(files.card)), await uploadToBucket("kyc-docs", userId, files.selfie, ext(files.selfie))];
        } catch (e) {
          setBusy(false);
          return setErr(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
        }
        fd.set("files", JSON.stringify(paths));
        // the server action redirects back with the result
        await submitIdCheck(fd);
        setBusy(false);
      }}
      className="flex flex-col gap-3"
    >
      <Label hint="ตรงกับบัญชีรับเงิน">ชื่อ-นามสกุลตามบัตรประชาชน<Input name="legal_name" defaultValue={name} required maxLength={120} /></Label>
      <Label hint="ถ่ายด้านหน้า ให้เห็นชื่อและรูปชัด (ปิดเลขบัตรบางส่วนได้)">รูปบัตรประชาชน<input type="file" accept="image/*" capture="environment" onChange={pick("card")} className="text-sm" /></Label>
      <Label hint="ถือบัตรไว้ข้างหน้า ให้เห็นหน้าคุณและบัตรในรูปเดียว">เซลฟี่คู่บัตร<input type="file" accept="image/*" capture="user" onChange={pick("selfie")} className="text-sm" /></Label>
      {err && <p role="alert" className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">{err}</p>}
      <div><Button type="submit" disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งให้แอดมินตรวจ"}</Button></div>
    </form>
  );
}
