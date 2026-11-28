import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { needsLegal } from "@/lib/legal";
import type { CoachingRelationship, Profile, UserRole } from "@/types/db";

/** columns a signed-in user may read on profiles (suspension reason and approver stay server-side) */
export const PROFILE_COLUMNS = "id, role, full_name, avatar_url, phone, invite_code, created_at, approved_at, suspended_at, erased_at, legal_accepted";

export const homePathFor = (role: UserRole) => (role === "admin" ? "/admin" : role === "trainer" ? "/trainer" : "/client");

/** user id จาก JWT ที่ verify แล้ว (cache ต่อ 1 request) */
export const getUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
});

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const userId = await getUserId();
  if (!userId) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", userId).single();
  return data ? ({ ...data, suspended_reason: null } as Profile) : null;
});

/** เทรนเนอร์ที่สมัครใหม่และยังไม่ได้รับอนุมัติ */
export const isPendingTrainer = (p: Pick<Profile, "role" | "approved_at" | "suspended_at">) => p.role === "trainer" && !p.approved_at && !p.suspended_at;

/**
 * ใช้ต้นทุกหน้าในโซน /trainer, /client และ /admin — ผิด role จะถูกส่งกลับหน้าของตัวเอง,
 * บัญชีที่ถูกระงับไปหน้า /suspended, เทรนเนอร์ที่รออนุมัติไปหน้า /pending
 * (ฐานข้อมูลบังคับซ้ำ: บัญชีที่ถูกระงับหรือรออนุมัติเข้าถึงข้อมูลลูกค้าไม่ได้)
 */
export async function requireRole(role: UserRole): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.suspended_at) redirect("/suspended");
  // the current terms + privacy notice (+ trainer agreement) must be accepted first (lib/legal.ts)
  if (needsLegal(profile)) redirect("/legal/accept");
  if (isPendingTrainer(profile)) redirect("/pending");
  if (profile.role !== role) redirect(homePathFor(profile.role));
  return profile;
}

/** ความสัมพันธ์ปัจจุบันของลูกค้า พร้อมข้อมูลเทรนเนอร์ */
export const getMyCoach = cache(async (clientId: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("coaching_relationships")
    .select(`*, trainer:profiles!coaching_relationships_trainer_id_fkey(${PROFILE_COLUMNS})`)
    .eq("client_id", clientId)
    .eq("status", "active")
    .maybeSingle();
  return data as (CoachingRelationship & { trainer: Profile }) | null;
});

/** เทรนเนอร์เปิดหน้าลูกค้า — ต้องเป็นลูกค้าของตัวเองเท่านั้น */
export async function requireMyClient(clientId: string) {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const { data } = await supabase
    .from("coaching_relationships")
    .select(`*, client:profiles!coaching_relationships_client_id_fkey(${PROFILE_COLUMNS})`)
    .eq("trainer_id", trainer.id)
    .eq("client_id", clientId)
    .eq("status", "active")
    .maybeSingle();
  if (!data) notFound();
  const rel = data as CoachingRelationship & { client: Profile };
  return { trainer, client: rel.client, relationship: rel };
}
