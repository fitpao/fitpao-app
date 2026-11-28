import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { LEGAL } from "@/lib/legal";

/**
 * PDPA right of access / portability: everything the signed-in account owns, as one JSON file.
 * Read with the user's own session, so row-level security decides what is included.
 * Uploaded photos, videos and documents are listed by path (ask the DPO for copies of the files).
 */
export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "ต้องเข้าสู่ระบบก่อน" }, { status: 401 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const id = profile.id;

  const q = async (label: string, run: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await run;
    return [label, error ? { error: error.message } : data ?? []] as const;
  };

  const common = [
    q("consents", supabase.from("consents").select("kind, version, accepted_at, withdrawn_at, source").eq("user_id", id).order("accepted_at")),
    q("data_requests", supabase.from("data_requests").select("kind, status, details, created_at, due_at, resolved_at, resolution").eq("user_id", id).order("created_at")),
    q("coaching_relationships", supabase.from("coaching_relationships").select("id, trainer_id, client_id, status, started_at").or(`client_id.eq.${id},trainer_id.eq.${id}`)),
    q("messages_sent", supabase.from("messages").select("relationship_id, body, image_path, created_at, read_at").eq("sender_id", id).order("created_at")),
    // chat with the trainer at the gym, reminder settings and the LINE link (README 6.45)
    q("gym_messages_sent", supabase.from("gym_messages").select("thread_id, body, image_path, created_at, read_at").eq("sender_id", id).order("created_at")),
    q("notify_prefs", supabase.from("notify_prefs").select("day_before, two_hours, push, line, updated_at").eq("user_id", id)),
    q("line_link", supabase.from("line_links").select("linked_at").eq("user_id", id)),
  ];
  const client = profile.role === "client" ? [
    q("messages_received", supabase.from("messages").select("relationship_id, sender_id, body, image_path, created_at").neq("sender_id", id).order("created_at")),
    q("intake", supabase.from("client_intakes").select("*").eq("client_id", id)),
    q("body_logs", supabase.from("body_logs").select("*").eq("client_id", id).order("log_date")),
    q("programs", supabase.from("programs").select("*, workouts(*, workout_exercises(*, set_logs(*)), workout_checkins(*))").eq("client_id", id).order("start_date")),
    q("meal_plans", supabase.from("meal_plans").select("*, meals(*)").eq("client_id", id).order("start_date")),
    q("meal_logs", supabase.from("meal_logs").select("*").eq("client_id", id).order("log_date")),
    q("form_checks", supabase.from("form_checks").select("*, form_check_comments(*)").eq("client_id", id).order("created_at")),
    q("supplements", supabase.from("supplements").select("*").eq("client_id", id)),
    q("supplement_logs", supabase.from("supplement_logs").select("*").eq("client_id", id).order("log_date")),
    q("progress_reports", supabase.from("progress_reports").select("*").eq("client_id", id).order("created_at")),
    q("lab_results", supabase.from("lab_results").select("*").eq("client_id", id).order("test_date")),
    q("blood_pressure", supabase.from("bp_logs").select("*").eq("client_id", id).order("measured_at")),
    q("prescriptions", supabase.from("med_entries").select("*").eq("client_id", id)),
    q("prescription_notes", supabase.from("med_notes").select("*").eq("client_id", id).order("created_at")),
    q("subscriptions", supabase.from("subscriptions").select("id, package_id, status, current_period_start, current_period_end, canceled_at, created_at, package:packages(name, duration_months)").eq("client_id", id).order("created_at")),
    q("payments", supabase.from("payments").select("id, subscription_id, amount_satang, currency, provider, status, paid_at, created_at, receipt_no").eq("client_id", id).order("created_at")),
    q("pack_requests", supabase.from("pack_requests").select("pack_id, kind, reason, days, note, files, status, granted_days, decision_note, created_at, decided_at").eq("client_id", id).order("created_at")),
  ] : [];
  const trainer = profile.role === "trainer" ? [
    q("application", supabase.from("trainer_applications").select("certification, cert_files, experience_years, specialties, social_url, about, legal_name, submitted_at").eq("trainer_id", id)),
    q("coach_page", supabase.from("coach_profiles").select("headline, about, experience_years, specialties, certs, social_url, published_at, updated_at").eq("trainer_id", id)),
    q("profile_requests", supabase.from("coach_profile_requests").select("kind, changes, bank_code, account_last4, holder_name, status, note, created_at, decided_at").eq("trainer_id", id).order("created_at")),
    q("online_prices", supabase.from("coach_package_prices").select("package_id, price_satang, approved_at, package:packages(name)").eq("trainer_id", id)),
    q("terms", supabase.from("trainer_terms").select("fee_pct, hold_days, rank, rank_mode, until").eq("trainer_id", id)),
    q("bank_account", supabase.from("trainer_bank_accounts").select("bank_code, account_last4, holder_name, updated_at, verified_at").eq("trainer_id", id)),
    q("earnings", supabase.rpc("my_earnings", { p_limit: 1000 })),
    q("payouts", supabase.from("payouts").select("amount_satang, bank_code, account_last4, status, failure_reason, requested_at, paid_at").eq("trainer_id", id).order("requested_at")),
  ] : [];

  const sections = Object.fromEntries(await Promise.all([...common, ...client, ...trainer]));
  await supabase.rpc("request_data_action", { p_kind: "export" }); // the record that a copy was given

  const body = {
    about: "ข้อมูลส่วนบุคคลของคุณจากฟิตเป้า (fitpao) ตาม พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล — ไฟล์รูป วิดีโอ และเอกสาร แสดงเป็นตำแหน่งไฟล์ ขอสำเนาไฟล์ได้ทางอีเมล DPO ในประกาศความเป็นส่วนตัว",
    exported_at: new Date().toISOString(),
    privacy_notice_version: LEGAL.privacy.version,
    account: { ...profile, email: (claims?.claims?.email as string | undefined) ?? null },
    ...sections,
  };
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="fitpao-my-data-${todayISO()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
