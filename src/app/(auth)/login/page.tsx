import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata = { title: "เข้าสู่ระบบ" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <>
      <div className="mb-6 text-center">
        <h1 className="text-[28px] leading-tight font-bold">เข้าสู่ระบบ</h1>
        <p className="mt-1 text-[15px] text-muted">เริ่มต้นเส้นทางสุขภาพที่ดีกว่ากับ <span className="font-semibold text-ink">FitPao</span></p>
      </div>
      <LoginForm next={next} initialError={error === "confirm" ? "ลิงก์ยืนยันหมดอายุหรือใช้ไปแล้ว ลองเข้าสู่ระบบอีกครั้ง" : undefined} />
      <p className="mt-6 text-center text-[15px] text-ink">
        ยังไม่มีบัญชีใช่ไหม?{" "}
        <Link href="/register" className="inline-flex min-h-11 items-center gap-0.5 font-semibold text-brand-ink underline-offset-4 hover:underline">
          สมัครสมาชิก <ChevronRight size={16} aria-hidden />
        </Link>
      </p>
    </>
  );
}
