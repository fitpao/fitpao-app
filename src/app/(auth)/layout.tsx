import Link from "next/link";
import { BrandLockup } from "@/components/brand";
import { aiSlots } from "@/lib/ai-images-data";

/**
 * Sign-in, sign-up and password pages (6.62, after the approved login reference): the FitPao lockup on a white-to-lavender
 * canvas with soft purple / lime shapes at the edges, the form in the middle, the legal links at the bottom.
 * The approved AI picture slot (auth.hero, README 6.48) is kept: none = the page as below.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const hero = (await aiSlots())["auth.hero"];
  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-[linear-gradient(180deg,#ffffff_0%,#f8f7fc_55%,#f1ecff_100%)] px-4 py-6">
      {/* decoration only: the brand's soft shapes in the corners */}
      <span aria-hidden className="pointer-events-none absolute -top-24 -left-28 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,rgba(112,71,235,0.20),rgba(112,71,235,0))]" />
      <span aria-hidden className="pointer-events-none absolute -right-24 -bottom-28 -z-10 size-80 rounded-full bg-[radial-gradient(closest-side,rgba(112,71,235,0.28),rgba(112,71,235,0))]" />
      <span aria-hidden className="pointer-events-none absolute -bottom-16 left-[-10%] -z-10 h-40 w-[70%] rotate-[-8deg] rounded-[100%] bg-[radial-gradient(closest-side,rgba(199,243,107,0.40),rgba(199,243,107,0))]" />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-6">
        {hero && <img src={hero.src} alt={hero.alt} className="mb-6 aspect-[3/2] w-full rounded-[20px] object-cover shadow-[var(--shadow-card)]" />}
        <div className="mb-7">
          <BrandLockup href="/" height={58} />
        </div>
        {children}
      </main>
      <footer className="mx-auto flex w-full max-w-sm flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
        <Link href="/legal/terms" className="inline-flex min-h-8 items-center hover:text-ink">ข้อกำหนดการใช้งาน</Link>
        <Link href="/legal/privacy" className="inline-flex min-h-8 items-center hover:text-ink">ความเป็นส่วนตัว</Link>
        <Link href="/legal" className="inline-flex min-h-8 items-center hover:text-ink">เอกสารทั้งหมด</Link>
      </footer>
    </div>
  );
}
