import { redirect } from "next/navigation";
import { Check, Hourglass } from "lucide-react";
import { getCurrentProfile, homePathFor, isPendingTrainer } from "@/lib/auth";
import { needsLegal } from "@/lib/legal";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { signOut } from "@/actions/auth";
import { Logo } from "@/components/brand";
import { ApplicationForm } from "@/components/auth/application-form";

export const metadata = { title: "รออนุมัติบัญชีเทรนเนอร์" };

/** A new trainer waits here until an admin approves the account */
export default async function PendingPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.suspended_at) redirect("/suspended");
  if (!isPendingTrainer(profile)) redirect(homePathFor(profile.role));
  if (needsLegal(profile)) redirect("/legal/accept");
  const supabase = await createClient();
  const [{ data: app }, { data: bank }] = await Promise.all([
    supabase.from("trainer_applications")
      .select("certification, cert_files, experience_years, specialties, social_url, about, photo_path, id_card_path, id_selfie_path, legal_name, submitted_at")
      .eq("trainer_id", profile.id).maybeSingle(),
    supabase.from("coach_profile_requests").select("bank_code, account_last4, holder_name, bank_book_path").eq("kind", "bank").eq("status", "pending").maybeSingle(),
  ]);
  // previews of what was sent: short links to the trainer's own private files
  const certFiles = ((app?.cert_files ?? []) as { name: string; path: string }[]);
  const paths = [app?.photo_path, app?.id_card_path, app?.id_selfie_path, bank?.bank_book_path, ...certFiles.map((c) => c.path)].filter((p): p is string => !!p);
  const signed = paths.length ? (await supabase.storage.from("kyc-docs").createSignedUrls(paths, 600)).data ?? [] : [];
  const url = (p: string | null | undefined) => (p ? signed.find((x) => x.path === p)?.signedUrl ?? null : null);
  const doc = (p: string | null | undefined) => (p ? { path: p, url: /\.pdf$/i.test(p) ? null : url(p) } : null);
  // an application from before files were asked for: its certificate names start the list
  const legacy = !certFiles.length && app?.certification ? app.certification.split(",").map((n: string) => ({ name: n.trim() })).filter((c: { name: string }) => c.name) : [];

  const steps = [
    { label: "สร้างบัญชีเทรนเนอร์", done: true },
    { label: app ? `ส่งใบสมัครแล้ว ${formatDateTime(app.submitted_at)}` : "ส่งใบสมัคร (ด้านล่าง)", done: !!app },
    { label: "ผู้ดูแลตรวจและอนุมัติ", done: false },
  ];

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-10">
      <Logo />
      <section className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6">
        <span className="grid size-11 place-items-center rounded-xl bg-yellow-soft text-ink"><Hourglass size={22} aria-hidden /></span>
        <div>
          <h1 className="text-xl font-semibold">รอผู้ดูแลอนุมัติบัญชีเทรนเนอร์</h1>
          <p className="mt-1 text-[15px] text-muted">
            สวัสดี {profile.full_name || "โค้ช"} เพื่อให้ลูกค้ามั่นใจ ทุกบัญชีเทรนเนอร์ต้องผ่านการตรวจก่อน เมื่ออนุมัติแล้วเข้าระบบอีกครั้งจะได้รหัสเชิญลูกค้าและเครื่องมือทั้งหมดทันที
          </p>
        </div>
        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-center gap-2.5 text-[15px]">
              <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-green text-on-accent" : "bg-surface-2 text-muted"}`}>
                {s.done ? <Check size={14} aria-label="เสร็จแล้ว" /> : i + 1}
              </span>
              <span className={s.done ? "" : "text-muted"}>{s.label}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="app-title" className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-6">
        <h2 id="app-title" className="text-lg font-semibold">ใบสมัคร</h2>
        <ApplicationForm
          userId={profile.id}
          name={profile.full_name ?? ""}
          sent={!!app}
          draft={{
            experience_years: app?.experience_years ?? null, specialties: app?.specialties ?? null, social_url: app?.social_url ?? null, about: app?.about ?? null,
            phone: profile.phone, legal_name: app?.legal_name ?? null,
            certs: certFiles.length ? certFiles.map((c) => ({ name: c.name, path: c.path, url: /\.pdf$/i.test(c.path) ? null : url(c.path), saved: true })) : legacy,
            photo: doc(app?.photo_path), idCard: doc(app?.id_card_path), selfie: doc(app?.id_selfie_path),
            bank: bank ? { bank_code: bank.bank_code as string, account_last4: bank.account_last4 as string, holder_name: bank.holder_name as string, book: doc(bank.bank_book_path as string | null) } : null,
          }}
        />
      </section>

      <form action={signOut}>
        <button type="submit" className="h-10 rounded-md border border-line px-4 text-[15px] font-medium hover:bg-surface-2">ออกจากระบบ</button>
      </form>
    </main>
  );
}
