import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Uptime check for UptimeRobot / Better Stack: 200 when the site and the database answer, 503 when the database does not.
 * Shows no data. Point the monitor at https://<your domain>/api/health every 5 minutes.
 */
export async function GET() {
  const started = Date.now();
  let db: "ok" | "error" = "error";
  try {
    const { error } = await createAdminClient().from("packages").select("id", { head: true, count: "exact" }).limit(1);
    db = error ? "error" : "ok";
  } catch {
    db = "error";
  }
  return NextResponse.json(
    { ok: db === "ok", db, ms: Date.now() - started, release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null, time: new Date().toISOString() },
    { status: db === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
