"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { LEGAL, signupDocs, signupField, type LegalKind } from "@/lib/legal";

/**
 * The sign-up step with every document for the role: summary, the full text on tap (in a scroll box),
 * and its own box. The texts are rendered on the server and passed in (components/legal/docs.tsx).
 */
export function SignupDocs({ role, texts }: { role: string; texts: Partial<Record<LegalKind, ReactNode>> }) {
  const docs = signupDocs(role);
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">อ่านเอกสารก่อนสมัคร ({docs.length} ฉบับ)</legend>
      {docs.map((d) => {
        const doc = LEGAL[d.kind];
        return (
          <div key={`${role}-${d.kind}`} className="rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)]">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-3.5 py-3 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{doc.title}</span>
                  <span className="block text-xs text-muted">{doc.summary} · ฉบับ {doc.version}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 pt-0.5 text-sm font-medium text-brand-ink">
                  <span className="group-open:hidden">อ่าน</span>
                  <span className="hidden group-open:inline">ย่อ</span>
                  <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
                </span>
              </summary>
              <div className="legal-box mx-3.5 mb-3 max-h-80 overflow-y-auto rounded-md border border-line bg-bg px-3.5 pb-4 text-sm" tabIndex={0} aria-label={`เนื้อหา${doc.title}`}>
                {texts[d.kind]}
              </div>
            </details>
            <label className="flex items-start gap-2.5 border-t border-line px-3.5 py-3 text-sm leading-6">
              <input type="checkbox" name={signupField(d.kind)} required={d.required} className="mt-1 size-4 shrink-0" />
              <span>
                {d.label}
                {d.required ? <span className="text-red"> *</span> : <span className="block text-xs text-muted">{d.note}</span>}
              </span>
            </label>
          </div>
        );
      })}
    </fieldset>
  );
}
