import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/one";
import type { Answers } from "@/lib/client-forms";

/** reads for forms sent to clients and the trainer's receipts (README 6.67), as the signed-in person (RLS: own rows) */
export interface FormRow {
  id: string; trainer_id: string; client_id: string; form_key: string; title: string; note: string | null; need_sign: boolean;
  status: "sent" | "done" | "canceled"; answers: Answers; filled_on: "client" | "trainer" | null; sent_at: string; done_at: string | null;
  client: { full_name: string } | null; trainer: { full_name: string; phone: string | null } | null;
}
export interface SigRow { subject_id: string; signer_name: string; strokes: string; device: string; signed_at: string }
const COLS = "id, trainer_id, client_id, form_key, title, note, need_sign, status, answers, filled_on, sent_at, done_at, client:profiles!client_forms_client_id_fkey(full_name), trainer:profiles!client_forms_trainer_id_fkey(full_name, phone)";
const tidy = (r: Record<string, unknown>) => ({ ...r, client: one(r.client as never), trainer: one(r.trainer as never) }) as unknown as FormRow;

/** null when the SQL isn't run yet (the page then says so) */
export async function formsOf(who: { trainer?: string; client?: string }, limit = 200): Promise<FormRow[] | null> {
  const supabase = await createClient();
  let q = supabase.from("client_forms").select(COLS).order("sent_at", { ascending: false }).limit(limit);
  q = who.trainer ? q.eq("trainer_id", who.trainer) : q.eq("client_id", who.client!);
  const { data, error } = await q;
  if (error) return null;
  return (data ?? []).map((r) => tidy(r as Record<string, unknown>));
}
export async function formById(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const [{ data }, { data: sig }, { data: tsig }] = await Promise.all([
    supabase.from("client_forms").select(COLS).eq("id", id).maybeSingle(),
    supabase.from("signatures").select("subject_id, signer_name, strokes, device, signed_at").eq("subject", "form").eq("subject_id", id).maybeSingle(),
    // the trainer's own signature on it, signed before sending (README 6.72)
    supabase.from("signatures").select("subject_id, signer_name, strokes, device, signed_at").eq("subject", "form_trainer").eq("subject_id", id).maybeSingle(),
  ]);
  return data ? { form: tidy(data as Record<string, unknown>), sig: (sig as SigRow | null) ?? null, trainerSig: (tsig as SigRow | null) ?? null } : null;
}

export interface ReceiptRow {
  id: string; trainer_id: string; client_id: string | null; doc_type: "receipt" | "tax_invoice"; doc_no: string; issued_on: string;
  seller: { name: string; address: string; tax_id?: string; branch?: string; phone?: string; vat_registered?: boolean };
  buyer_name: string; buyer_address: string | null; buyer_tax_id: string | null; buyer_branch: string | null;
  items: { desc: string; qty: number; unit_satang: number }[]; subtotal_satang: number; vat_bps: number; vat_satang: number; total_satang: number; vat_included: boolean;
  paid_by: string; note: string | null; status: "issued" | "void"; void_reason: string | null; voided_at: string | null; created_at: string;
  /** the "ผู้รับเงิน" signature (README 6.72); null on older receipts */ seller_sign?: string | null;
}
export async function receiptsOf(who: { trainer?: string; client?: string }, limit = 300): Promise<ReceiptRow[] | null> {
  const supabase = await createClient();
  let q = supabase.from("trainer_receipts").select("*").order("issued_on", { ascending: false }).order("doc_no", { ascending: false }).limit(limit);
  q = who.trainer ? q.eq("trainer_id", who.trainer) : q.eq("client_id", who.client!);
  const { data, error } = await q;
  return error ? null : ((data ?? []) as ReceiptRow[]);
}
