"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formOf } from "@/lib/tool-forms";
import { Paper, type Ctx } from "./paper";

/** pick a client to fill in their name, then print (or save as PDF from the print dialog) */
export function PrintForm({ formKey, base, clients }: { formKey: string; base: Omit<Ctx, "client">; clients: { id: string; name: string }[] }) {
  const [cid, setCid] = useState("");
  const f = formOf(formKey);
  if (!f) return null;
  const c: Ctx = { ...base, client: clients.find((x) => x.id === cid)?.name ?? "" };
  return (
    <>
      <div className="no-print flex flex-wrap items-end gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
          ใส่ชื่อลูกค้าให้
          <select value={cid} onChange={(e) => setCid(e.target.value)} className="h-10 min-w-0 rounded-md border border-line bg-surface px-3 text-[15px]">
            <option value="">ไม่ระบุ (เว้นว่างไว้เขียนเอง)</option>
            {clients.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <Button type="button" onClick={() => window.print()}><Printer size={18} aria-hidden /> พิมพ์ / บันทึก PDF</Button>
      </div>
      <p className="no-print -mt-2 text-xs text-muted">มือถือ: กดพิมพ์ แล้วเลือก “บันทึกเป็น PDF” เพื่อส่งให้ลูกค้าทาง LINE หรืออีเมล</p>
      <Paper f={f} c={c} />
    </>
  );
}
