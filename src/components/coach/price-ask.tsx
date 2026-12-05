"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { DocField, type DocValue } from "@/components/coach/doc-field";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/field";

const MAX_FILES = 5; // MAX_PRICE_FILES in lib/pricing (kept here so the client bundle stays small)

/**
 * why + the proof (pictures/PDF up to 5 straight to the trainer's private folder, and/or a link): used by the price sheet.
 * The fields are controlled so what the trainer typed stays after the server answers with an error (React resets
 * uncontrolled fields when a form action finishes).
 */
export function ProofFields({ userId }: { userId: string }) {
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const [files, setFiles] = useState<(DocValue | null)[]>([null]);
  const [keys, setKeys] = useState([0]);
  const proof = files.filter((f): f is DocValue => !!f).map((f, i) => ({ name: (f.name ?? `หลักฐาน ${i + 1}`).slice(0, 120), path: f.path }));
  return (
    <>
      <Label hint="แอดมินเห็น เช่น สอนที่ยิม X ราคา 1,500/ครั้งมา 2 ปี, รับลูกค้าออนไลน์เดือนละ 4,000 มา 1 ปี, ได้ใบ ISSA Nutritionist เพิ่ม">
        เหตุผล
        <Textarea name="reason" rows={3} minLength={10} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} />
      </Label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">หลักฐาน (รูปหรือ PDF ไม่เกิน {MAX_FILES} ไฟล์)</span>
        {files.map((_, i) => (
          <DocField key={keys[i]} userId={userId} name={`proof_${keys[i]}`} label={`หลักฐานที่ ${i + 1}`} hint="ใบเสร็จ/ตารางราคาเดิม รูปผลงาน หรือใบรับรอง (ปิดชื่อลูกค้าก่อนส่ง)"
            onChange={(v) => setFiles((f) => f.map((x, j) => (j === i ? v : x)))} />
        ))}
        {files.length < MAX_FILES && (
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => { setFiles((f) => [...f, null]); setKeys((k) => [...k, Math.max(...k) + 1]); }}>
            <Plus size={16} aria-hidden /> เพิ่มไฟล์
          </Button>
        )}
        <input type="hidden" name="files" value={JSON.stringify(proof)} />
      </div>
      <Label hint="ไม่บังคับถ้าแนบไฟล์แล้ว: เพจหรือเว็บที่เห็นราคาเดิม/ผลงาน">
        ลิงก์
        <Input name="link" type="url" inputMode="url" placeholder="https://" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} />
      </Label>
    </>
  );
}
