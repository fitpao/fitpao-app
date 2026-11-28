"use client";

import { useState, type ReactNode } from "react";
import { uploadToBucket } from "@/lib/upload";
import { Button } from "@/components/ui/button";

/**
 * A form with an optional picture: the admin's browser uploads it to the public promo bucket (promo/{folder}/…),
 * then the form goes to the server action with the path in image_path.
 */
export function UploadForm({ action, folder, label, hint, children, submit, className = "" }: { action: (fd: FormData) => Promise<void>; folder: "campaigns" | "partners" | "ads" | "sponsors"; label: string; hint: string; children: ReactNode; submit: string; className?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className={className}
      action={async (fd) => {
        setErr("");
        if (file) {
          if (file.size > 2 * 1024 * 1024) return setErr("รูปใหญ่เกิน 2 MB");
          if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setErr("ใช้รูป JPG, PNG หรือ WebP");
          setBusy(true);
          try {
            fd.set("image_path", await uploadToBucket("promo", folder, file, file.type.split("/")[1].replace("jpeg", "jpg")));
          } catch (e) {
            setBusy(false);
            return setErr(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
          }
        }
        await action(fd);
        setBusy(false);
      }}
    >
      {children}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {label}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm font-normal" />
        <span className="text-xs font-normal text-muted">{hint}</span>
      </label>
      {err && <p role="alert" className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">{err}</p>}
      <div><Button type="submit" disabled={busy}>{busy ? "กำลังบันทึก…" : submit}</Button></div>
    </form>
  );
}
