import "server-only";

/**
 * Transactional email through Resend (https://resend.com) — one HTTPS call, no SDK.
 * Needs RESEND_API_KEY and EMAIL_FROM (an address on a domain verified in Resend), optional EMAIL_REPLY_TO.
 * Not configured → nothing is sent and the caller is told, so the admin page can say so.
 */
export interface EmailMessage { to: string; subject: string; html: string; text: string }
export type EmailResult = { status: "sent"; id: string } | { status: "skipped"; reason: string } | { status: "failed"; reason: string };

export const emailConfigured = () => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

export async function sendEmail(m: EmailMessage): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.info(`[email] not configured — would send "${m.subject}" to ${m.to}`);
    return { status: "skipped", reason: "ยังไม่ได้ตั้งค่า RESEND_API_KEY / EMAIL_FROM" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: [m.to], subject: m.subject, html: m.html, text: m.text,
        ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !json.id) return { status: "failed", reason: json.message ?? `HTTP ${res.status}` };
    return { status: "sent", id: json.id };
  } catch (e) {
    return { status: "failed", reason: e instanceof Error ? e.message : "ส่งไม่สำเร็จ" };
  }
}
