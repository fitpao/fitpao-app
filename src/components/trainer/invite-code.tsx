"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function InviteCode({ code, siteUrl }: { code: string; siteUrl: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${siteUrl}/register?code=${code}`;

  async function copy() {
    // the getting-started guide waits for the first client once the link has been shared
    window.dispatchEvent(new Event("fitpao:invite"));
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("คัดลอกลิงก์นี้", link);
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted">รหัสเชิญลูกค้า</p>
        <p className="num text-xl font-semibold tracking-[0.25em]">{code}</p>
      </div>
      <button
        type="button"
        onClick={copy}
        data-tour="invite"
        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-surface-2"
      >
        {copied ? <Check size={16} className="text-green" /> : <Copy size={16} />}
        {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์สมัคร"}
      </button>
    </div>
  );
}
