import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";

export const metadata = { title: "เข้าสู่ระบบ" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <>
      <h1 className="text-center text-[28px] leading-tight font-bold">เข้าสู่ระบบ</h1>
      <p className="mt-1 mb-6 text-center text-[15px] text-muted">เริ่มต้นเส้นทางสุขภาพที่ดีกว่ากับ FitPao</p>
      <LoginForm next={next} initialError={error === "confirm" ? "ลิงก์ยืนยันหมดอายุหรือใช้ไปแล้ว ลองเข้าสู่ระบบอีกครั้ง" : undefined} />
      <p className="mt-6 text-center text-sm text-muted">
        ยังไม่มีบัญชี?{" "}
        <Link href="/register" className="font-semibold text-brand-ink underline-offset-4 hover:underline">
          สมัครสมาชิก
        </Link>
      </p>
    </>
  );
}
