import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { LEGAL, LEGAL_ORDER, legalHref } from "@/lib/legal";
import { formatThaiDate } from "@/lib/dates";

export const metadata = { title: "เอกสารและนโยบาย" };

export default function LegalIndex() {
  return (
    <>
      <h1 className="text-2xl font-semibold">เอกสารและนโยบาย</h1>
      <p className="mt-2 text-[15px] text-muted">ข้อตกลงและนโยบายทั้งหมดของฟิตเป้า แต่ละฉบับมีเลขเวอร์ชัน และระบบเก็บเวลาที่คุณยอมรับแต่ละฉบับไว้</p>
      <ul className="mt-6 divide-y divide-line rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
        {LEGAL_ORDER.map((k) => {
          const d = LEGAL[k];
          return (
            <li key={k}>
              <Link href={legalHref(k)} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{d.title}</span>
                  <span className="block text-sm text-muted">{d.summary}</span>
                  <span className="mt-0.5 block text-xs text-muted">สำหรับ{d.audience} · {d.when} · ฉบับ {d.version} มีผล {formatThaiDate(d.effective, "short")}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
