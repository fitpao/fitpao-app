import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/password-forms";

export const metadata = { title: "ลืมรหัสผ่าน" };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <>
      <h1 className="mb-2 text-center text-[28px] font-semibold">ลืมรหัสผ่าน</h1>
      <p className="mb-6 text-[15px] text-muted">กรอกอีเมลที่ใช้สมัคร เราจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ให้</p>
      <ForgotPasswordForm initialError={error === "link" ? "ลิงก์หมดอายุ ใช้ไปแล้ว หรือเปิดคนละเบราว์เซอร์กับที่ขอ ขอลิงก์ใหม่ได้เลย" : undefined} />
      <p className="mt-6 text-sm text-muted">
        นึกออกแล้ว?{" "}
        <Link href="/login" className="font-medium text-brand-ink underline-offset-4 hover:underline">เข้าสู่ระบบ</Link>
      </p>
    </>
  );
}
