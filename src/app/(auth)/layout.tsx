import Link from "next/link";
import { BrandLockup } from "@/components/brand";
import { aiSlots } from "@/lib/ai-images-data";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // an approved AI picture the team put here (README 6.48); none = the page as before
  const hero = (await aiSlots())["auth.hero"];
  return (
    <div className="auth-canvas flex min-h-dvh flex-col px-4 py-6">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-6">
        {hero && <img src={hero.src} alt={hero.alt} className="mb-6 aspect-[3/2] w-full rounded-[20px] object-cover shadow-[var(--shadow-card)]" />}
        <div className="mb-8">
          <BrandLockup href="/" height={76} />
        </div>
        {children}
      </main>
      <footer className="mx-auto flex w-full max-w-sm flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
        <Link href="/legal/terms" className="hover:text-ink">ข้อกำหนดการใช้งาน</Link>
        <Link href="/legal/privacy" className="hover:text-ink">ความเป็นส่วนตัว</Link>
        <Link href="/legal" className="hover:text-ink">เอกสารทั้งหมด</Link>
      </footer>
    </div>
  );
}
