import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, type EmailMessage } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { expiryReminderEmail, paymentSuccessEmail, reminderDue } from "@/lib/emails/billing";

/**
 * Send an email once per key (email_log): the key is claimed first, so a webhook delivered twice or two cron runs
 * never send the same email twice. "Not configured" releases the key, so it goes out once Resend is set up.
 */
export async function sendOnce(db: SupabaseClient, key: string, userId: string | null, msg: EmailMessage) {
  const { data: claimed } = await db.from("email_log").upsert({ key, user_id: userId }, { onConflict: "key", ignoreDuplicates: true }).select("key");
  if (!claimed?.length) return "duplicate" as const;
  const r = await sendEmail(msg);
  if (r.status === "skipped") {
    await db.from("email_log").delete().eq("key", key);
    return "skipped" as const;
  }
  await db.from("email_log").update({ status: r.status, detail: r.status === "sent" ? r.id : r.reason.slice(0, 300) }).eq("key", key);
  return r.status;
}

async function emailOf(db: SupabaseClient, userId: string) {
  const { data } = await db.auth.admin.getUserById(userId);
  const email = data?.user?.email;
  return email && !email.endsWith("@invalid.local") ? email : null;
}

/** "payment succeeded" with the receipt link, after the webhook (or the return page) activates the package */
export async function sendPaymentReceipt(paymentId: string) {
  const db = createAdminClient();
  const { data: pay } = await db
    .from("payments")
    .select("id, client_id, amount_satang, status, paid_at, receipt_no, receipt_name, subscription:subscriptions(upgrade_of, current_period_start, current_period_end, package:packages(name))")
    .eq("id", paymentId)
    .maybeSingle();
  if (!pay || pay.status !== "succeeded" || !pay.paid_at) return "skipped";
  const sub = (Array.isArray(pay.subscription) ? pay.subscription[0] : pay.subscription) as
    | { upgrade_of: string | null; current_period_start: string | null; current_period_end: string | null; package: { name: string } | { name: string }[] | null }
    | null;
  const pkg = Array.isArray(sub?.package) ? sub?.package[0] : sub?.package;
  const to = await emailOf(db, pay.client_id);
  if (!to) return "skipped";
  const msg = paymentSuccessEmail({
    name: pay.receipt_name ?? "", siteUrl: siteUrl(), paymentId: pay.id, receiptNo: pay.receipt_no, packageName: pkg?.name ?? "แพ็กเกจฟิตเป้า",
    amountSatang: pay.amount_satang, paidAt: pay.paid_at, periodStart: sub?.current_period_start ?? null, periodEnd: sub?.current_period_end ?? null, upgrade: !!sub?.upgrade_of,
  });
  return sendOnce(db, `receipt:${pay.id}`, pay.client_id, { to, ...msg });
}

/** daily: packages ending in 7 days and tomorrow (nothing renewed after them) */
export async function sendExpiryReminders(now = Date.now()) {
  const db = createAdminClient();
  const { data, error } = await db.rpc("expiring_memberships", { p_days: 8 });
  if (error) throw new Error(`expiring_memberships: ${error.message}`);
  const out = { checked: 0, sent: 0, skipped: 0, failed: 0, duplicate: 0 };
  for (const m of (data ?? []) as { client_id: string; subscription_id: string; period_end: string; package_name: string; full_name: string; email: string | null }[]) {
    out.checked++;
    const due = reminderDue(m.period_end, now);
    if (!due || !m.email || m.email.endsWith("@invalid.local")) continue;
    const msg = expiryReminderEmail({ name: m.full_name, siteUrl: siteUrl(), packageName: m.package_name, periodEnd: m.period_end, daysLeft: due.daysLeft });
    const r = await sendOnce(db, `${due.kind}:${m.subscription_id}`, m.client_id, { to: m.email, ...msg });
    out[r]++;
  }
  return out;
}
