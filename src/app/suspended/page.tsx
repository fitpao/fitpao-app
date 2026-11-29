import { redirect } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/actions/auth";
import { Logo } from "@/components/brand";

export const metadata = { title: "บัญชีถูกระงับ" };

export default async function SuspendedPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (!profile.suspended_at) redirect(homePathFor(profile.role));
  const { data: reason } = await (await createClient()).rpc("my_suspension_reason");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Logo />
      <section className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6">
        <span className="grid size-11 place-items-center rounded-xl bg-red-soft text-red"><ShieldOff size={22} aria-hidden /></span>
        <h1 className="text-xl font-semibold">บัญชีนี้ถูกระงับชั่วคราว</h1>
        {typeof reason === "string" && reason && <p className="text-[15px]">เหตุผล: {reason}</p>}
        <p className="text-[15px] text-muted">ข้อมูลของคุณยังอยู่ครบ ถ้าคิดว่าเป็นความผิดพลาด ติดต่อผู้ดูแลระบบ</p>
        <form action={signOut}>
          <button type="submit" className="mt-2 h-10 rounded-md border border-line px-4 text-[15px] font-medium hover:bg-surface-2">ออกจากระบบ</button>
        </form>
      </section>
    </main>
  );
}
