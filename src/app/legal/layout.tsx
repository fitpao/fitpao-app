import Link from "next/link";
import { Logo } from "@/components/brand";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <Logo height={26} />
          <Link href="/legal" className="text-sm font-medium text-muted hover:text-ink">เอกสารทั้งหมด</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 pb-16">{children}</main>
    </div>
  );
}
