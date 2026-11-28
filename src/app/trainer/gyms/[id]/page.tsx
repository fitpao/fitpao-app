import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { partnerGym } from "@/lib/gym-data";
import { GymStore } from "@/components/gyms/gym-store";
import { AdminNotice } from "@/components/admin/notice";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "ยิม" };

export default async function TrainerGymPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireRole("trainer");
  if (!(await getSwitches()).gyms) notFound();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const found = await partnerGym(id);
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-4">
      <Link href="/trainer/gyms" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ยิม</Link>
      <PageHeader title={found.gym.name} description={found.gym.area ?? undefined} />
      <AdminNotice error={sp.error} />
      <GymStore gym={found.gym} products={found.products} buyer="trainer" />
    </div>
  );
}
