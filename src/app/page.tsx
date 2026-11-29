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
        {/* 6.62: the brand band with the athletes (approved welcome reference), the lime key action */}
        <div className="hero hero-athletes hero-landing relative overflow-hidden rounded-[28px] px-5 pt-7 pb-6 shadow-[0_24px_48px_-24px_rgba(50,21,116,0.7)] md:px-8 md:pt-10 md:pb-9">
          <div className="relative md:max-w-[62%]">
            <p className="mb-3 font-display text-base font-semibold text-[#ddf8a0] md:text-lg">ฟิตตรงเป้า ก้าวไปด้วยกัน</p>
            <h1 className="font-display text-[32px] leading-[1.18] font-bold tracking-tight md:text-5xl">
              โค้ชออนไลน์ที่ลูกค้าเปิดดูได้กลางยิม
            </h1>
            <p className="mt-4 max-w-md text-base text-white/85 md:text-lg">
              เทรนเนอร์วางโปรแกรมและแผนอาหาร ลูกค้าบันทึกน้ำหนักที่ยกจริง ส่งคลิปตรวจฟอร์ม และคุยกันได้ในที่เดียว
            </p>
          </div>
          <div className="relative mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register" size="lg" variant="key" className="px-7">
              สร้างบัญชี
            </ButtonLink>
            <Link href="/login" className="inline-flex h-12 items-center justify-center rounded-full border border-white/40 bg-white/10 px-6 text-base font-semibold text-white backdrop-blur-sm hover:bg-white/20">
              ฉันมีบัญชีแล้ว
            </Link>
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
