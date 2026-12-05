"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ChevronRight, LogIn, UserPlus } from "lucide-react";
import { LOGO, ICON, type BrandIcon } from "@/lib/brand-assets";
import { BRAND } from "@/components/brand";

/**
 * The first screen of the app for someone signed out (README 6.65): three slides on lavender with a purple panel and a
 * lime "เริ่มต้นใช้งาน" (from the approved splash design), then one question — have you got an account? Someone who
 * has seen the slides before lands on the question straight away. The athletes picture is decoration (AI-made).
 */

type Slide = { title: [string, string]; sub: string; art: { hero: true } | { center: BrandIcon; around: [BrandIcon, BrandIcon, BrandIcon] } };

const SEEN = "fp-welcome-seen";

/** the purple sweep with a lime edge at the foot of a slide (the first slide's picture has its own) */
function Wave() {
  return (
    <svg aria-hidden viewBox="0 0 400 80" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[72px] w-full">
      <path d="M0 34 C120 76 270 70 400 4 L400 80 L0 80 Z" fill="#c7f36b" />
      <path d="M0 22 C110 70 260 82 400 30 L400 80 L0 80 Z" fill="#5a2cc4" />
    </svg>
  );
}

function Art({ art, first }: { art: Slide["art"]; first: boolean }) {
  if ("hero" in art)
    return (
      <div className="flex h-full flex-col justify-end">
        <Image
          src="/brand/v5/onboarding-hero.webp"
          alt=""
          width={864}
          height={666}
          priority={first}
          unoptimized
          draggable={false}
          className="welcome-hero pointer-events-none h-auto max-h-full w-[106%] max-w-none self-center select-none object-contain object-bottom"
        />
      </div>
    );
  const [a, b, c] = art.around;
  const icon = (n: BrandIcon, cls: string, size: number) => (
    <Image src={ICON[n]} alt="" width={size} height={size} unoptimized draggable={false} className={`absolute select-none drop-shadow-[0_10px_18px_rgba(50,21,116,0.22)] ${cls}`} />
  );
  return (
    <div className="relative h-full w-full">
      <span aria-hidden className="absolute top-1/2 left-1/2 size-60 -translate-x-1/2 -translate-y-[58%] rounded-full bg-[radial-gradient(circle,rgba(112,71,235,0.22)_0%,rgba(112,71,235,0)_70%)]" />
      {icon(art.center, "top-1/2 left-1/2 -translate-x-1/2 -translate-y-[62%]", 168)}
      {icon(a, "top-[8%] left-[6%] -rotate-12", 92)}
      {icon(b, "top-[6%] right-[6%] rotate-12", 84)}
      {icon(c, "bottom-[24%] right-[10%] rotate-6", 88)}
      <Wave />
    </div>
  );
}

export function Welcome({ gyms }: { gyms: boolean }) {
  const slides: Slide[] = [
    { title: ["แพลตฟอร์มฟิตเนสและสุขภาพ", "แบบครบวงจร"], sub: "Global fitness & wellness platform", art: { hero: true } },
    { title: ["โค้ชตัวจริงวางโปรแกรม", "และแผนอาหารให้คุณ"], sub: "Train · Eat · Progress · Coach", art: { center: "workout", around: ["meal", "chat", "formcheck"] } },
    gyms
      ? { title: ["เทรนที่ยิมใกล้บ้าน", "จองและจ่ายในแอป"], sub: "Train anywhere · Pay securely", art: { center: "gym", around: ["calendar", "qr", "wallet"] } }
      : { title: ["เห็นผลทุกสัปดาห์", "ตัวเลขชัด ไม่ต้องเดา"], sub: "Track your progress", art: { center: "chart", around: ["body", "results", "trophy"] } },
  ];
  const [step, setStep] = useState<"slides" | "ask">("slides");
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  // #start = the question (the phone's back button returns to the slides); seen before = straight to the question
  useEffect(() => {
    const read = () => setStep(location.hash === "#start" ? "ask" : "slides");
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN) === "1";
    } catch {
      /* private window: show the slides */
    }
    if (seen && location.hash !== "#start") history.replaceState(null, "", "#start");
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  function start() {
    try {
      localStorage.setItem(SEEN, "1");
    } catch {
      /* fine without it */
    }
    location.hash = "start";
  }
  function back() {
    history.replaceState(null, "", location.pathname + location.search);
    setStep("slides");
  }
  const go = (i: number) => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: "smooth" });
  const onScroll = () => {
    const el = track.current;
    if (el) setAt(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
  };

  const lockupW = 260;
  const lockup = (
    <Image src={LOGO.lockup.src} alt={`${BRAND.th} (FitPao)`} width={lockupW} height={Math.round((lockupW * LOGO.lockup.height) / LOGO.lockup.width)} unoptimized priority draggable={false} className="h-auto w-[min(260px,70vw)] select-none" />
  );

  if (step === "ask")
    return (
      <div className="welcome-frame auth-bg">
        <div className="flex items-center px-4 pt-4">
          <button type="button" onClick={back} aria-label="ย้อนกลับ" className="grid size-11 place-items-center rounded-full text-ink hover:bg-white/70">
            <ArrowLeft size={22} aria-hidden />
          </button>
        </div>
        <main className="flex flex-1 flex-col px-6 pb-6">
          <div className="mt-2 flex flex-col items-center text-center">
            {lockup}
            <p className="mt-2 font-display text-[17px] font-semibold text-brand-ink">{BRAND.tagline}</p>
          </div>
          <h1 className="mt-10 font-display text-[28px] leading-tight font-bold"><span className="inline-block">มีบัญชี {BRAND.th}</span> <span className="inline-block">แล้วหรือยัง?</span></h1>
          <p className="mt-2 text-[15px] text-muted">ลูกค้า เทรนเนอร์ และยิม ใช้บัญชีเดียวกันในแอปนี้</p>
          <div className="mt-6 flex flex-col gap-3">
            <Link href="/register" className="welcome-choice bg-[#c7f36b] text-[#1a0b3d] shadow-[0_10px_24px_-10px_rgba(130,190,40,0.8)]">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/60"><UserPlus size={24} aria-hidden /></span>
              <span className="min-w-0 flex-1"><b className="block text-[18px]">ยังไม่มี สร้างบัญชีใหม่</b><span className="block text-[14px] opacity-80">ใช้เวลาไม่ถึง 1 นาที</span></span>
              <ChevronRight size={22} aria-hidden />
            </Link>
            <Link href="/login" className="welcome-choice border border-line bg-surface text-ink">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-ink"><LogIn size={24} aria-hidden /></span>
              <span className="min-w-0 flex-1"><b className="block text-[18px]">มีแล้ว เข้าสู่ระบบ</b><span className="block text-[14px] text-muted">อีเมลหรือเบอร์ที่สมัครไว้</span></span>
              <ChevronRight size={22} className="text-muted" aria-hidden />
            </Link>
          </div>
          <footer className="mt-auto flex flex-wrap justify-center gap-x-4 gap-y-1 pt-8 text-xs text-muted">
            <Link href="/legal/terms" className="hover:text-ink">ข้อกำหนดการใช้งาน</Link>
            <Link href="/legal/privacy" className="hover:text-ink">ความเป็นส่วนตัว</Link>
            <Link href="/legal/refund" className="hover:text-ink">นโยบายคืนเงิน</Link>
            <Link href="/legal" className="hover:text-ink">เอกสารทั้งหมด</Link>
          </footer>
        </main>
      </div>
    );

  return (
    <div className="welcome-frame welcome-bg">
      <header className="relative z-10 flex flex-col items-center px-6 pt-6">
        <Link href="/login" className="absolute top-5 right-4 rounded-full px-3 py-2 text-sm font-semibold text-brand-ink hover:bg-white/60">เข้าสู่ระบบ</Link>
        <div className="mt-8">{lockup}</div>
      </header>

      <section aria-roledescription="carousel" aria-label="แนะนำแอป" className="relative flex min-h-0 flex-1 flex-col">
        <div ref={track} onScroll={onScroll} className="no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto">
          {slides.map((s, i) => (
            <div key={i} role="group" aria-roledescription="slide" aria-label={`${i + 1} จาก ${slides.length}: ${s.title.join("")}`} className="relative h-full min-h-[300px] w-full shrink-0 snap-center">
              <Art art={s.art} first={i === 0} />
            </div>
          ))}
        </div>

        <div className="welcome-panel">
          <div className="relative">
            <h2 className="text-center font-display text-[clamp(20px,6.2vw,25px)] leading-tight font-bold italic text-white" aria-live="polite">
              {slides[at]?.title.map((t) => <span key={t} className="block whitespace-nowrap">{t}</span>)}
            </h2>
            <p className="mt-1.5 text-center text-[12px] font-medium tracking-[0.2em] text-white/80 uppercase">{slides[at]?.sub}</p>
            <div className="mt-5 flex justify-center gap-2">
              {slides.map((_, i) => (
                <button key={i} type="button" onClick={() => go(i)} aria-label={`สไลด์ ${i + 1}`} aria-current={at === i ? "true" : undefined}
                  className={`h-1.5 rounded-full transition-all ${at === i ? "w-9 bg-[#c7f36b]" : "w-6 bg-white/40 hover:bg-white/60"}`} />
              ))}
            </div>
            <button type="button" onClick={start} className="mt-6 h-14 w-full rounded-full bg-[linear-gradient(180deg,#d9fb86_0%,#bdec4f_100%)] text-[20px] font-bold text-[#1a0b3d] shadow-[0_10px_24px_-8px_rgba(150,210,50,0.75)] active:translate-y-px">
              เริ่มต้นใช้งาน
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
