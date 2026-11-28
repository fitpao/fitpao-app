import { FileText } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A trainer's private document (ID card, selfie, bank book, certificate, proof for a price request): opens through /admin/doc, which writes the
 * look to the audit log and hands out a link that works for one minute. A plain link (never prefetched).
 */
export function DocLink({ path, kind, children }: { path: string; kind: "cert" | "photo" | "id_card" | "selfie" | "book" | "evidence" | "medical"; children: ReactNode }) {
  return (
    <a href={`/admin/doc?p=${encodeURIComponent(path)}&k=${kind}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">
      <FileText size={14} aria-hidden /> {children}
    </a>
  );
}
