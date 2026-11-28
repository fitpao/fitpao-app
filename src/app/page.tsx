import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { Logo } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

const SAMPLE = [
  { name: "Back Squat", plan: "4 × 6", sets: ["100×6", "100×6", "100×5", "95×6"] },
  { name: "Romanian Deadlift", plan: "3 × 8–10", sets: ["80×10", "80×9", "80×8"] },
  { name: "Walking Lunge", plan: "3 × 12", sets: ["20×12", "20×12", ""] },
];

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

      <main className="grid flex-1 items-center gap-6 py-8 md:grid-cols-[1.15fr_1fr] md:gap-10 md:py-16">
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

        {/* ตัวอย่างหน้าบันทึกการฝึกของลูกค้า */}
        <div className="rounded-[20px] border border-line bg-surface p-4 md:p-5" aria-label="ตัวอย่างสมุดบันทึกการฝึก">
          <div className="flex items-baseline justify-between">
            <p className="fp-bar font-display text-lg font-semibold">Lower A</p>
            <p className="text-sm text-muted">วันพุธ</p>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {SAMPLE.map((ex) => (
              <li key={ex.name} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{ex.name}</span>
                  <span className="num text-sm text-muted">{ex.plan}</span>
                </div>
                <div className="mt-2 flex gap-1.5">
                  {ex.sets.map((s, i) => (
                    <span
                      key={i}
                      className={`num flex h-9 min-w-14 items-center justify-center rounded-md border px-2 text-sm ${
                        s ? "border-green bg-green-soft text-ink" : "border-dashed border-line text-muted"
                      }`}
                    >
                      {s || `เซ็ต ${i + 1}`}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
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
