import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendSoonReminders, sendWellnessReminders } from "@/lib/notify-onsite";
import { topUpWeekly } from "@/lib/standing-data";
import { reportError } from "@/lib/monitoring";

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
 * Every 15 minutes (vercel.json; needs Vercel Pro — on Hobby, call it from another scheduler with the same header):
 * 1) reminders 2 hours before sessions at the gym (README 6.45)
 * 1b) the same for Wellness bookings (README 6.46)
 * 2) weekly bookings: book the days that just opened (once a day is enough; running more often is harmless)
 */
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!authorized(request.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result: Record<string, unknown> = {};
  try {
    result.soon = await sendSoonReminders();
  } catch (e) {
    await reportError(e, { job: "soon_reminders" });
    result.soon = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    result.wellness = await sendWellnessReminders();
  } catch (e) {
    await reportError(e, { job: "wellness_reminders" });
    result.wellness = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    result.weekly = await topUpWeekly();
  } catch (e) {
    await reportError(e, { job: "weekly_bookings" });
    result.weekly = { error: e instanceof Error ? e.message : String(e) };
  }
  return NextResponse.json({ ok: true, ...result });
}
