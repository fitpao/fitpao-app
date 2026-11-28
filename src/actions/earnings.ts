"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { BANK_KEY_MISSING, bankKey, payoutProvider, payoutsAreMock } from "@/lib/payouts";
import { seal } from "@/lib/payouts/seal";
import { bankAccountSchema, firstIssue, payoutAmountSchema } from "@/lib/validators";
import type { ActionResult } from "./workouts";
import { ownPath } from "@/lib/coach";
import { closeRequest } from "@/lib/coach-data";

/**
 * Ask for a payout account (first one or a change). It waits for the admin, who compares the name and the last
 * 4 digits with the bank book page; until then withdrawals keep going to the current account. The full number is
 * sealed for the admin's transfer; the admin can approve or turn it down but never type an account in.
 */
export async function saveBankAccount(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const trainer = await requireRole("trainer");
  const parsed = bankAccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const b = parsed.data;
  const book = String(formData.get("bank_book_path") ?? "");
  if (!ownPath(trainer.id, book)) return { ok: false, error: "แนบรูปหน้าสมุดบัญชี (เห็นชื่อและเลขบัญชี)" };
  const key = bankKey();
  // transfers by hand need the sealed number; test mode (mock) works without it
  if (!key && !payoutProvider()) return { ok: false, error: BANK_KEY_MISSING };
  const db = createAdminClient();
  // written with the secret key: trainers can't write requests or accounts directly
  await closeRequest(db, trainer.id, "bank", [book]);
  const { error } = await db.from("coach_profile_requests").insert({
    trainer_id: trainer.id, kind: "bank", bank_code: b.bank_code, account_last4: b.account_number.slice(-4), holder_name: b.holder_name,
    account_enc: key ? seal(b.account_number, key) : null, bank_book_path: book,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/trainer/earnings");
  revalidatePath("/trainer/profile");
  return { ok: true };
}

/** The database checks the amount against the cleared balance and locks per trainer (RPC request_payout) */
export async function requestPayout(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireRole("trainer");
  const parsed = payoutAmountSchema.safeParse(String(formData.get("amount") ?? ""));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { data: payoutId, error } = await supabase.rpc("request_payout", { p_amount: parsed.data });
  if (error) return { ok: false, error: error.message };
  try {
    const admin = createAdminClient();
    const { data: p } = await admin.from("payouts").select("trainer_id, amount_satang").eq("id", payoutId).single();
    const { data: bank } = await admin.from("trainer_bank_accounts").select("provider_recipient_id").eq("trainer_id", p!.trainer_id).single();
    const ref = await payoutProvider()?.transfer({ payoutId, recipientId: bank?.provider_recipient_id ?? null, amountSatang: p!.amount_satang });
    if (ref) await admin.from("payouts").update({ provider_ref: ref }).eq("id", payoutId);
  } catch (e) {
    console.error("transfer failed; payout stays processing for manual handling", e);
  }
  revalidatePath("/trainer/earnings");
  return { ok: true };
}

/** Test mode only: pretend the bank finished the transfer */
export async function simulatePayoutPaid(formData: FormData) {
  if (!payoutsAreMock()) throw new Error("Mock payouts are disabled");
  const trainer = await requireRole("trainer");
  await createAdminClient()
    .from("payouts")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("id", String(formData.get("payout_id")))
    .eq("trainer_id", trainer.id)
    .eq("status", "processing");
  revalidatePath("/trainer/earnings");
}
