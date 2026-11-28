import { supabaseUrl } from "@/lib/env";

/** a profile picture's path in the public avatars bucket: "{user id}/{file}" (README 6.54) */
export const AVATAR_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]{1,120}$/;

/** the picture's address, or null (no picture, or a value that isn't a file in the avatars bucket) */
export function avatarSrc(path: string | null | undefined): string | null {
  return path && AVATAR_PATH.test(path) && !path.includes("..") ? `${supabaseUrl().replace(/\/$/, "")}/storage/v1/object/public/avatars/${path}` : null;
}
