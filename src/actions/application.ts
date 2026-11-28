"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, isPendingTrainer } from "@/lib/auth";
import { bankAccountSchema, firstIssue, trainerApplicationSchema } from "@/lib/validators";
import { ownPath, parseCertFiles } from "@/lib/coach";
import { closeRequest } from "@/lib/coach-data";
import { BANK_KEY_MISSING, bankKey, payoutProvider } from "@/lib/payouts";
import { seal } from "@/lib/payouts/seal";

export type ApplicationState = { ok?: boolean; error?: string } | undefined;

/**
 * A new trainer tells the admin who they are while waiting (the database only accepts it while still waiting):
 * certificates with their files, a profile photo, the ID card, a selfie holding it, and the payout account with its
 * bank book page. Files were uploaded from the browser to the private kyc-docs bucket; only their paths come here.
 */
export async function saveTrainerApplication(_: ApplicationState, formData: FormData): Promise<ApplicationState> {
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  if (!isPendingTrainer(me)) redirect("/");
  const certs = parseCertFiles(me.id, formData.get("certs"));
  if (typeof certs === "string") return { error: certs };
  const parsed = trainerApplicationSchema.safeParse({
    ...Object.fromEntries(["experience_years", "specialties", "social_url", "about", "phone"].map((k) => [k, formData.get(k) ?? ""])),
    certification: certs.map((c) => c.name).join(", ").slice(0, 200),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const a = parsed.data;
  const doc = (k: string, label: string) => {
    const v = String(formData.get(k) ?? "");
    return ownPath(me.id, v) ? v : label;
  };
  const photo = doc("photo_path", "แนบรูปโปรไฟล์ (หน้าชัด ไม่ใส่แว่นดำ)");
  const card = doc("id_card_path", "แนบรูปบัตรประชาชน");
  const selfie = doc("id_selfie_path", "แนบรูปถ่ายถือคู่บัตรประชาชน");
  for (const v of [photo, card, selfie]) if (!v.includes("/")) return { error: v };
  const legal = String(formData.get("legal_name") ?? "").trim().replace(/\s+/g, " ");
  if (legal.length < 2 || legal.length > 120) return { error: "ใส่ชื่อ-นามสกุลตามบัตรประชาชน" };

  const db = createAdminClient();
  // the payout account: required once; sent again only when the number is typed again
  const { data: bankReq } = await db.from("coach_profile_requests").select("id, bank_book_path").eq("trainer_id", me.id).eq("kind", "bank").eq("status", "pending").maybeSingle();
  const typed = String(formData.get("account_number") ?? "").trim() !== "";
  const book = String(formData.get("bank_book_path") ?? "");
  let bankRow: Record<string, unknown> | null = null;
  if (typed || !bankReq) {
    const b = bankAccountSchema.safeParse(Object.fromEntries(["bank_code", "account_number", "holder_name", "confirm"].map((k) => [k, formData.get(k) ?? ""])));
    if (!b.success) return { error: firstIssue(b.error) };
    if (!ownPath(me.id, book)) return { error: "แนบรูปหน้าสมุดบัญชี (เห็นชื่อและเลขบัญชี)" };
    const key = bankKey();
    if (!key && !payoutProvider()) return { error: BANK_KEY_MISSING };
    bankRow = {
      trainer_id: me.id, kind: "bank", bank_code: b.data.bank_code, account_last4: b.data.account_number.slice(-4), holder_name: b.data.holder_name,
      account_enc: key ? seal(b.data.account_number, key) : null, bank_book_path: book,
    };
  } else if (ownPath(me.id, book) && book !== bankReq.bank_book_path) {
    // a clearer bank book photo for the same account
    await db.from("coach_profile_requests").update({ bank_book_path: book }).eq("id", bankReq.id);
    if (bankReq.bank_book_path) await db.storage.from("kyc-docs").remove([bankReq.bank_book_path as string]);
  }

  // files replaced by new ones are removed (the trainer's own folder only)
  const { data: prev } = await db.from("trainer_applications").select("cert_files, photo_path, id_card_path, id_selfie_path").eq("trainer_id", me.id).maybeSingle();
  const supabase = await createClient();
  const [{ error }, { error: phoneError }] = await Promise.all([
    supabase.from("trainer_applications").upsert({
      trainer_id: me.id, certification: a.certification, experience_years: a.experience_years,
      specialties: a.specialties || null, social_url: a.social_url || null, about: a.about || null,
      cert_files: certs, photo_path: photo, id_card_path: card, id_selfie_path: selfie, legal_name: legal,
    }),
    supabase.from("profiles").update({ phone: a.phone }).eq("id", me.id),
  ]);
  if (error || phoneError) return { error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" };
  if (prev) {
    const now = new Set([photo, card, selfie, ...certs.map((c) => c.path)]);
    const old = [prev.photo_path, prev.id_card_path, prev.id_selfie_path, ...((prev.cert_files ?? []) as { path: string }[]).map((c) => c.path)];
    const stale = old.filter((p): p is string => !!p && !now.has(p) && ownPath(me.id, p));
    if (stale.length) await db.storage.from("kyc-docs").remove(stale);
  }
  if (bankRow) {
    await closeRequest(db, me.id, "bank", [book]);
    const { error: bankError } = await db.from("coach_profile_requests").insert(bankRow);
    if (bankError) return { error: "บันทึกบัญชีรับเงินไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }
  revalidatePath("/pending");
  return { ok: true };
}
