import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedUrlMap } from "@/lib/storage";
import type { Message } from "@/types/db";

/** ข้อความล่าสุด 100 รายการของห้อง + signed URL ของรูป */
export async function loadThread(supabase: SupabaseClient, relationshipId: string, table: "messages" | "gym_messages" = "messages") {
  const { data } = await supabase
    .from(table)
    .select("*")
    .eq(table === "gym_messages" ? "thread_id" : "relationship_id", relationshipId)
    .order("created_at", { ascending: false })
    .limit(100);
  const messages = ((data ?? []) as Message[]).reverse();
  const imageUrls = await signedUrlMap(supabase, "chat-images", messages.map((m) => m.image_path));
  return { messages, imageUrls };
}
