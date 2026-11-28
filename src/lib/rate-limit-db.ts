import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bucketKey, LIMITS, type LimitRule } from "@/lib/rate-limit";

const secret = () => process.env.RATE_LIMIT_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "dev-only";

/**
 * Count one attempt in each bucket (rule + value) and say whether any is now over its limit.
 * Values that are missing (no IP on a local machine) are skipped. If the table isn't there yet (migration not run)
 * or the database errors, the attempt is allowed: these limits are an extra wall, not the only one.
 */
export async function overLimit(checks: [LimitRule, string | null | undefined][]): Promise<boolean> {
  const todo = checks.filter((c): c is [LimitRule, string] => !!c[1]);
  if (!todo.length) return false;
  try {
    const db = createAdminClient();
    const answers = await Promise.all(
      todo.map(([rule, value]) => db.rpc("rate_hit", { p_bucket: bucketKey(rule, value, secret()), p_limit: LIMITS[rule].max, p_window_seconds: LIMITS[rule].seconds })),
    );
    return answers.some((a) => !a.error && a.data === false);
  } catch {
    return false;
  }
}
