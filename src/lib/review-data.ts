import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { canReview, reviewStats, shortName, type ReviewStats } from "@/lib/reviews";

/** Trainer reviews as the server reads them (clients can't read other people's reviews directly). */
export interface ReviewRow {
  id: string; trainer_id: string; client_id: string; rating: number; body: string | null; reply: string | null; replied_at: string | null;
  hidden_at: string | null; hide_reason: string | null; created_at: string; updated_at: string; who: string;
}
const COLS = "id, trainer_id, client_id, rating, body, reply, replied_at, hidden_at, hide_reason, created_at, updated_at, client:profiles!trainer_reviews_client_id_fkey(full_name)";
const one = <T,>(v: T | T[] | null | undefined) => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;
const shape = (r: Record<string, unknown>): ReviewRow => ({ ...(r as unknown as ReviewRow), who: shortName(one(r.client as { full_name: string } | null)?.full_name) });

/** stars of many trainers at once (hidden reviews don't count) */
export async function reviewStatsFor(trainerIds: string[]): Promise<Map<string, ReviewStats>> {
  const out = new Map<string, ReviewStats>();
  if (!trainerIds.length) return out;
  const { data } = await createAdminClient().from("trainer_reviews").select("trainer_id, rating").in("trainer_id", trainerIds).is("hidden_at", null).limit(10000);
  for (const id of trainerIds) out.set(id, reviewStats((data ?? []).filter((r) => r.trainer_id === id).map((r) => r.rating as number)));
  return out;
}

/** a trainer's reviews, newest first (others see only shown ones; the trainer and admin see hidden ones too) */
export async function reviewsOf(trainerId: string, o: { limit?: number; hidden?: boolean } = {}): Promise<ReviewRow[]> {
  let q = createAdminClient().from("trainer_reviews").select(COLS).eq("trainer_id", trainerId).order("created_at", { ascending: false }).limit(o.limit ?? 20);
  if (!o.hidden) q = q.is("hidden_at", null);
  const { data } = await q;
  return (data ?? []).map((r) => shape(r as Record<string, unknown>));
}

/** the latest reviews across all trainers, for the admin */
export async function latestReviews(o: { low?: boolean; hidden?: boolean; limit?: number } = {}) {
  let q = createAdminClient().from("trainer_reviews").select(`${COLS}, trainer:profiles!trainer_reviews_trainer_id_fkey(full_name)`).order("created_at", { ascending: false }).limit(o.limit ?? 100);
  if (o.low) q = q.lte("rating", 2);
  if (o.hidden) q = q.not("hidden_at", "is", null);
  const { data } = await q;
  return (data ?? []).map((r) => ({ ...shape(r as Record<string, unknown>), trainer: one((r as { trainer: unknown }).trainer as { full_name: string } | null)?.full_name || "เทรนเนอร์", client: one((r as { client: unknown }).client as { full_name: string } | null)?.full_name || "ลูกค้า" }));
}

/** may this client review this trainer, and their review so far */
export async function myReview(clientId: string, trainerId: string) {
  const db = createAdminClient();
  const [{ count }, { data: paid }, { data: mine }] = await Promise.all([
    db.from("onsite_sessions").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("trainer_id", trainerId).eq("status", "done"),
    db.from("payments").select("paid_at").eq("client_id", clientId).eq("trainer_id", trainerId).eq("status", "succeeded").not("paid_at", "is", null).limit(50),
    db.from("trainer_reviews").select(COLS).eq("client_id", clientId).eq("trainer_id", trainerId).maybeSingle(),
  ]);
  return { can: canReview({ doneSessions: count ?? 0, onlinePaidAt: (paid ?? []).map((p) => p.paid_at as string) }), mine: mine ? shape(mine as Record<string, unknown>) : null };
}

/** trainers this client had sessions done with and hasn't reviewed yet (the nudge on เทรนที่ยิม) */
export async function trainersToReview(clientId: string) {
  const db = createAdminClient();
  const [{ data: done }, { data: reviewed }] = await Promise.all([
    db.from("onsite_sessions").select("trainer_id, starts_at, trainer:profiles!onsite_sessions_trainer_id_fkey(full_name)").eq("client_id", clientId).eq("status", "done").order("starts_at", { ascending: false }).limit(200),
    db.from("trainer_reviews").select("trainer_id").eq("client_id", clientId),
  ]);
  const seen = new Set((reviewed ?? []).map((r) => r.trainer_id as string));
  const out: { id: string; name: string; last: string }[] = [];
  for (const s of done ?? []) {
    if (seen.has(s.trainer_id as string)) continue;
    seen.add(s.trainer_id as string);
    out.push({ id: s.trainer_id as string, name: one(s.trainer as unknown as { full_name: string } | null)?.full_name || "เทรนเนอร์", last: s.starts_at as string });
  }
  return out;
}

/** the reviews this client wrote (to edit them, and to see replies or why one was hidden) */
export async function reviewsBy(clientId: string) {
  const { data } = await createAdminClient().from("trainer_reviews").select(`${COLS}, trainer:profiles!trainer_reviews_trainer_id_fkey(full_name)`).eq("client_id", clientId).order("updated_at", { ascending: false }).limit(50);
  return (data ?? []).map((r) => ({ ...shape(r as Record<string, unknown>), trainer: one((r as { trainer: unknown }).trainer as { full_name: string } | null)?.full_name || "เทรนเนอร์" }));
}
