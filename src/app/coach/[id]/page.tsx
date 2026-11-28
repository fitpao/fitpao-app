import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarCheck, MessageCircle, Smartphone } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { coachCard } from "@/lib/coach-data";
import { coachMonthly } from "@/lib/coach-prices-data";
import { formatTHB } from "@/lib/format";
import { reviewsOf } from "@/lib/review-data";
import { Logo } from "@/components/brand";
import { CoachCardView } from "@/components/coach/coach-card";
import { ReviewItem } from "@/components/reviews/stars";
import { buttonClass } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await coachCard((await params).id);
  if (!c) return { title: "ไม่พบโค้ช", robots: { index: false } };
  return {
    title: `${c.name} · โค้ช`,
    description: c.headline ?? `โค้ชบนฟิตเป้า${c.specialties.length ? ` · ${c.specialties.join(", ")}` : ""}`,
    // the trainer agreed to show this to clients; search engines are kept out until that is decided separately
    robots: { index: false, follow: false },
    openGraph: c.photoUrl ? { images: [{ url: c.photoUrl, width: 512, height: 512 }] } : undefined,
  };
}

/**
 * The coach page: what clients see when they tap a trainer's name or scan the QR on the business card.
 * Open to anyone (no login). Nothing private: no file, ID or bank detail, and only checked certificates say "ตรวจแล้ว".
 */
export default async function CoachPage({ params }: Props) {
  const { id } = await params;
  const c = await coachCard(id);
  if (!c) notFound();
  const [me, sw, reviews, monthly] = await Promise.all([getCurrentProfile(), getSwitches(), c.reviews ? reviewsOf(c.id, { limit: 5 }) : Promise.resolve([]), coachMonthly(id)]);
  const isMe = me?.id === c.id;
  const client = me?.role === "client";
  const register = c.inviteCode ? `/register?code=${encodeURIComponent(c.inviteCode)}` : "/register";
  const gym = sw.onsite && sw.find && c.bookable;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-5 px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <BackButton fallback={me ? (me.role === "client" ? "/client" : me.role === "trainer" ? "/trainer" : "/") : "/"} />
        <Logo href="/" />
        {isMe && <Link href="/trainer/profile" className="text-sm font-medium text-brand-ink">แก้โปรไฟล์</Link>}
      </div>
      {isMe && <p className="rounded-md bg-brand-soft px-3 py-2 text-sm text-brand-ink">นี่คือหน้าที่ลูกค้าเห็นเมื่อกดชื่อคุณหรือสแกน QR</p>}

      <section className="rounded-[16px] border border-line bg-surface p-5">
        <CoachCardView c={c} />
      </section>

      <section aria-label="เริ่มเทรนกับโค้ช" className="flex flex-col gap-2.5 rounded-[16px] border border-line bg-surface p-5">
        {/* the price before signing up: the coach's price, the only one clients see (README 6.31, 6.33) */}
        {monthly && <p className="text-center text-[15px]">เทรนออนไลน์ <b className="num">{formatTHB(monthly.price)}</b> / เดือน</p>}
        {!me && (
          <Link href={register} className={buttonClass("primary", "lg")}><Smartphone size={18} aria-hidden /> เทรนออนไลน์กับโค้ช</Link>
        )}
        {client && (
          <Link href="/client/chat" className={buttonClass("secondary", "lg")}><MessageCircle size={18} aria-hidden /> ไปที่แชทกับโค้ชของฉัน</Link>
        )}
        {gym && (
          <Link href={`/client/find/${c.id}`} className={buttonClass(me ? "primary" : "secondary", "lg")}><CalendarCheck size={18} aria-hidden /> นัดเทรนที่ยิม</Link>
        )}
        <p className="text-center text-xs text-muted">
          {!me ? "สมัครฟรีด้วยรหัสเชิญของโค้ช แล้วเลือกแพ็กเกจในแอป" : gym ? "นัดเทรนตัวต่อตัวที่ยิม ดูราคาและเวลาว่างได้ก่อนจ่าย" : "ดูโค้ชคนอื่นได้ที่หน้าหาเทรนเนอร์"}
        </p>
      </section>

      {reviews.length > 0 && (
        <section aria-labelledby="rev-h" className="rounded-[16px] border border-line bg-surface">
          <h2 id="rev-h" className="px-4 pt-4 text-sm font-semibold text-muted">รีวิวจากลูกค้า</h2>
          <ul>{reviews.map((r) => <ReviewItem key={r.id} r={r} trainerName={c.name} />)}</ul>
        </section>
      )}

      <p className="text-center text-xs text-muted">ฟิตเป้าตรวจใบรับรองที่มีป้าย &quot;ตรวจแล้ว&quot; จากไฟล์ที่โค้ชส่ง และยืนยันตัวตนโค้ชก่อนเปิดรับลูกค้า</p>
    </main>
  );
}
