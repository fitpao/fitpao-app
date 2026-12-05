"use client";

import { useState } from "react";
import { SIG_H, SIG_W } from "@/lib/signature";
import { SignaturePad } from "@/components/sign/signature-pad";

/** the "ผู้รับเงิน" signature on a receipt (README 6.72): the saved one, or drawn now (and saved for next time) */
export function SellerSign({ saved }: { saved?: string | null }) {
  const ok = !!saved && /^([ML]\d{1,3} \d{1,3})+$/.test(saved);
  const [useSaved, setUseSaved] = useState(ok);
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
      <h2 className="text-[17px] font-semibold">ลายเซ็นผู้รับเงิน</h2>
      {ok && (
        <label className="flex items-center gap-3">
          <input type="checkbox" name="use_saved_sign" checked={useSaved} onChange={(e) => setUseSaved(e.target.checked)} className="size-4 accent-[var(--brand)]" />
          <svg viewBox={`0 0 ${SIG_W} ${SIG_H}`} className="h-16 w-48 rounded-md border border-line bg-surface-2 text-ink" role="img" aria-label="ลายเซ็นที่บันทึกไว้">
            <path d={saved!} fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-[15px]">ใช้ลายเซ็นที่บันทึกไว้</span>
        </label>
      )}
      {!useSaved && (
        <>
          <SignaturePad name="seller_strokes" required label="เซ็นในกรอบ" />
          <label className="inline-flex items-center gap-2 text-[15px]"><input type="checkbox" name="save_sign" defaultChecked className="size-4 accent-[var(--brand)]" /> บันทึกลายเซ็นนี้ไว้ใช้ครั้งต่อไป</label>
        </>
      )}
      <p className="text-xs text-muted">พิมพ์อยู่เหนือ “ผู้รับเงิน” บนเอกสาร</p>
    </section>
  );
}
