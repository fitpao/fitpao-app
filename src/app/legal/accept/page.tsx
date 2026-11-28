import Link from "next/link";
import { redirect } from "next/navigation";
import { FileCheck } from "lucide-react";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { LEGAL, legalHref, needsLegal, requiredLegal } from "@/lib/legal";
import { formatThaiDate } from "@/lib/dates";
import { signOut } from "@/actions/auth";
import { AcceptForm } from "@/components/legal/accept-form";

export const metadata = { title: "ยอมรับข้อกำหนด" };

/** Accounts that have not accepted the current terms / privacy notice (/ trainer agreement) land here first */
export default async function AcceptPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const { next } = await searchParams;
  if (!needsLegal(profile)) redirect(homePathFor(profile.role));
  const docs = requiredLegal(profile.role).map((k) => LEGAL[k]);
  const updated = !!profile.legal_accepted;
  return (
    <section className="flex flex-col gap-5 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6">
      <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand-ink"><FileCheck size={22} aria-hidden /></span>
      <div>
        <h1 className="text-xl font-semibold">{updated ? "เอกสารมีฉบับใหม่" : "อ่านและยอมรับก่อนใช้งาน"}</h1>
        <p className="mt-1 text-[15px] text-muted">
          {updated ? "เราปรับปรุงเอกสารด้านล่าง อ่านฉบับใหม่แล้วกดยอมรับเพื่อใช้งานต่อ" : "ก่อนใช้งานฟิตเป้า อ่านเอกสารด้านล่างแล้วกดยอมรับ ระบบจะบันทึกเวลาและฉบับที่คุณยอมรับไว้"}
        </p>
      </div>
      <ul className="divide-y divide-line rounded-[16px] border border-line">
        {docs.map((d) => (
          <li key={d.kind} className="flex items-center justify-between gap-3 px-4 py-3">
            <span>
              <span className="block font-medium">{d.title}</span>
              <span className="block text-xs text-muted">ฉบับ {d.version} · มีผล {formatThaiDate(d.effective, "short")}</span>
            </span>
            <Link href={legalHref(d.kind)} target="_blank" className="shrink-0 text-sm font-medium text-brand-ink underline underline-offset-4">อ่าน</Link>
          </li>
        ))}
      </ul>
      <AcceptForm next={next} label={`ฉันอ่านและยอมรับ${docs.map((d) => d.title).join(" ")}แล้ว`} />
      <form action={signOut}>
        <button type="submit" className="text-sm text-muted underline underline-offset-4 hover:text-ink">ไม่ยอมรับ ออกจากระบบ</button>
      </form>
    </section>
  );
}
