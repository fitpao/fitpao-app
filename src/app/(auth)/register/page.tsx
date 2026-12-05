import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";
import { business } from "@/lib/business";
import { getPricing } from "@/lib/pricing-data";
import { rankTable, upcomingTable } from "@/lib/pricing";
import { DisclaimerDoc, HealthConsentDoc, PrivacyDoc, RefundDoc, TermsDoc, TrainerAgreementDoc } from "@/components/legal/docs";

export const metadata = { title: "สมัครสมาชิก" };

// ลิงก์เชิญจากเทรนเนอร์: /register?code=ABC123
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const b = business();
  const pricing = await getPricing();
  // full texts of every document, rendered here and shown in the sign-up step (components/auth/signup-docs.tsx)
  const texts = {
    terms: <TermsDoc b={b} />,
    privacy: <PrivacyDoc b={b} />,
    trainer: <TrainerAgreementDoc b={b} fees={rankTable(pricing, "online")} upcoming={upcomingTable(pricing, "online")} />,
    disclaimer: <DisclaimerDoc />,
    refund: <RefundDoc b={b} />,
    health: <HealthConsentDoc b={b} />,
  };
  return (
    <>
      <h1 className="mb-6 text-center text-[26px] leading-tight font-bold">สร้างบัญชี</h1>
      <RegisterForm defaultCode={code} texts={texts} />
      <p className="mt-6 text-sm text-muted">
        มีบัญชีแล้ว?{" "}
        <Link href="/login" className="font-medium text-brand-ink underline-offset-4 hover:underline">
          เข้าสู่ระบบ
        </Link>
      </p>
    </>
  );
}
