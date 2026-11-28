import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** สร้าง signed URL หลายไฟล์ในครั้งเดียว (bucket เป็น private ทั้งหมด) — คืน map path → url */
export async function signedUrlMap(
  supabase: SupabaseClient,
  bucket: "form-videos" | "meal-photos" | "chat-images" | "body-photos" | "medical-docs",
  paths: (string | null | undefined)[],
  expiresIn = 3600,
): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  if (unique.length === 0) return {};
  const { data } = await supabase.storage.from(bucket).createSignedUrls(unique, expiresIn);
  const map: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) map[d.path] = d.signedUrl;
  return map;
}
