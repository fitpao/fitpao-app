import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { Logo } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

export default async function Home() {
  const profile = await getCurrentProfile();
  if (profile) redirect(homePathFor(profile.role));

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 py-6 md:px-8">
      <header className="flex items-center justify-between">
        <Logo />
        <ButtonLink href="/login" variant="ghost" size="sm">
          เข้าสู่ระบบ
        </ButtonLink>
      </header>

      <main className="flex flex-1 flex-col justify-center py-8 md:py-16">
        <div>
          <p className="mb-3 font-display text-lg font-semibold text-brand-ink">ฟิตตรงเป้า ก้าวไปด้วยกัน</p>
          <h1 className="font-display text-4xl leading-[1.15] font-bold tracking-tight md:text-5xl">
            โค้ชออนไลน์ที่ลูกค้าเปิดดูได้กลางยิม
          </h1>
          <p className="mt-4 max-w-md text-lg text-muted">
            เทรนเนอร์วางโปรแกรมและแผนอาหาร ลูกค้าบันทึกน้ำหนักที่ยกจริง ส่งคลิปตรวจฟอร์ม และคุยกันได้ในที่เดียว
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register" size="lg" variant="key">
              สร้างบัญชี
            </ButtonLink>
            <ButtonLink href="/login" size="lg" variant="secondary">
              ฉันมีบัญชีแล้ว
            </ButtonLink>
          </div>
        </div>
      </main>
      <footer className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-5 gap-y-2 px-4 py-6 text-sm text-muted md:px-8">
        <Link href="/legal/terms" className="hover:text-ink">ข้อกำหนดการใช้งาน</Link>
        <Link href="/legal/privacy" className="hover:text-ink">ความเป็นส่วนตัว</Link>
        <Link href="/legal/refund" className="hover:text-ink">นโยบายคืนเงิน</Link>
        <Link href="/legal" className="hover:text-ink">เอกสารทั้งหมด</Link>
      </footer>
    </div>
  );
}
