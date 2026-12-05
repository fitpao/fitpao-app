import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendExpiryReminders } from "@/lib/notify";
import { sendSessionReminders } from "@/lib/notify-onsite";
import { reportError } from "@/lib/monitoring";
import { sendOwnPackReminders } from "@/lib/own-pack-reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const authorized = (header: string | null) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Every morning (vercel.json → 01:00 UTC = 08:00 Bangkok). Vercel sends "Authorization: Bearer $CRON_SECRET".
 * 1) daily_maintenance(): ended packages → expired, checkouts never paid in 30 days → canceled (pg_cron runs it too)
 * 2) reminder emails 7 days and 1 day before a package ends (each sent once)
 * 3) เทรนที่ยิม: tomorrow's sessions, to the client and the trainer (in the app + email, once each)
 */
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!authorized(request.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result: Record<string, unknown> = {};
  try {
    const { data, error } = await createAdminClient().rpc("daily_maintenance");
    if (error) throw new Error(`daily_maintenance: ${error.message}`);
    result.maintenance = data;
  } catch (e) {
    await reportError(e, { job: "daily_maintenance" });
    result.maintenance = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    result.sessionReminders = await sendSessionReminders();
  } catch (e) {
    await reportError(e, { job: "session_reminders" });
    result.sessionReminders = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    result.reminders = await sendExpiryReminders();
  } catch (e) {
    await reportError(e, { job: "expiry_reminders" });
    result.reminders = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    result.ownPacks = await sendOwnPackReminders();
  } catch (e) {
    await reportError(e, { job: "own_pack_reminders" });
    result.ownPacks = { error: e instanceof Error ? e.message : String(e) };
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
