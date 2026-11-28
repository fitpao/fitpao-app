import "server-only";
import { audit } from "@/lib/admin";
import { checkCase, type NoteKind } from "@/lib/cases";
import type { createAdminClient } from "@/lib/supabase/admin";

/** server helpers for case files (not actions: callers check the admin first) */
type Db = ReturnType<typeof createAdminClient>;

/** a line on the case timeline (append-only) */
export async function addCaseNote(db: Db, caseId: string, authorId: string, kind: NoteKind, body: string) {
  await db.from("case_notes").insert({ case_id: caseId, author_id: authorId, kind, body: body.slice(0, 2000) });
}
/** the trainer's open case, or a new one (suspending always goes into a case) */
export async function openCaseFor(db: Db, trainerId: string, adminId: string, category: string, summary: string) {
  const { data: open } = await db.from("trainer_cases").select("id").eq("trainer_id", trainerId).eq("status", "open").order("opened_at", { ascending: false }).limit(1).maybeSingle();
  if (open) return open.id as string;
  const { data } = await db.from("trainer_cases").insert({ trainer_id: trainerId, category: checkCase({ category, summary }) ? "other" : category, summary: summary.slice(0, 1000).padEnd(5, "."), opened_by: adminId }).select("id").single();
  if (data) await audit(db, adminId, "case_open", "user", trainerId, { case: data.id, category });
  return (data?.id as string | undefined) ?? null;
}

