import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ownStaged } from "@/lib/self-edit";

type Db = ReturnType<typeof createAdminClient>;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * Publish a picture the user uploaded to their own pic-staging folder (README 6.43): only their own file, only a
 * JPEG/PNG/WebP under 2 MB (the browser shrinks it first, which also drops the photo's location data), copied to the
 * public bucket under the owner's folder, then the staged copy is removed. Returns the public path, or null.
 */
export async function publishStaged(db: Db, uploader: string, staged: string, bucket: "coach-photos" | "gym-photos", folder: string, kind: "cover" | "logo"): Promise<string | null> {
  if (!ownStaged(uploader, staged)) return null;
  const { data, error } = await db.storage.from("pic-staging").download(staged);
  if (error || !data) return null;
  const ext = TYPES[data.type];
  if (!ext || data.size > 2 * 1024 * 1024) { await db.storage.from("pic-staging").remove([staged]); return null; }
  const path = `${folder}/${kind}-${Date.now()}.${ext}`;
  const up = await db.storage.from(bucket).upload(path, data, { contentType: data.type, cacheControl: "86400", upsert: false });
  await db.storage.from("pic-staging").remove([staged]);
  return up.error ? null : path;
}
export const gymPhotoUrl = (db: Db, p: string | null | undefined) => (p ? db.storage.from("gym-photos").getPublicUrl(p).data.publicUrl : null);

/** log each self-made change with the value before (the team sees them on แก้ข้อมูล and may put one back) */
export async function logSelfEdits(db: Db, by: string, target: { type: "coach" | "gym"; id: string }, before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) {
  if (!fields.length) return;
  const { error } = await db.from("self_edits").insert(fields.map((f) => ({ by_user: by, target_type: target.type, target_id: target.id, field: f, before: before[f] ?? null, after: after[f] ?? null })));
  if (error) console.error("[self_edits]", error.message);
}
