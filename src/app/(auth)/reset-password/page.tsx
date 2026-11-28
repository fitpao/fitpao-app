import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { NewPasswordForm } from "@/components/auth/password-forms";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "ตั้งรหัสผ่านใหม่" };

/** Reached from the reset email (the link signs the user in first) or from the account page */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/forgot-password?error=link");
  const { done } = await searchParams;
  if (done) {
    return (
      <div role="status" className="flex flex-col gap-4 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-5">
        <CheckCircle2 size={28} className="text-green" aria-hidden />
        <div>
          <h1 className="text-lg font-semibold">เปลี่ยนรหัสผ่านแล้ว</h1>
          <p className="mt-1 text-[15px] text-muted">ครั้งหน้าเข้าสู่ระบบด้วยรหัสผ่านใหม่</p>
        </div>
        <Link href={homePathFor(profile.role)} className={buttonClass("primary", "lg", "self-start")}>ไปหน้าแรก</Link>
      </div>
    );
  }
  return (
    <>
      <h1 className="mb-2 text-center text-[28px] font-semibold">ตั้งรหัสผ่านใหม่</h1>
      <p className="mb-6 text-[15px] text-muted">สำหรับบัญชี {profile.full_name || "ของคุณ"}</p>
      <NewPasswordForm />
    </>
  );
}
