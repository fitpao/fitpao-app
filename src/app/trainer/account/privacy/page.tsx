import { requireRole } from "@/lib/auth";
import { PrivacyCenter } from "@/components/account/privacy-center";

export const metadata = { title: "ข้อมูลส่วนตัวและความยินยอม" };

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const profile = await requireRole("trainer");
  return <PrivacyCenter profile={profile} notice={await searchParams} />;
}
