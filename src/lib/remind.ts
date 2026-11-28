/**
 * Reminders before sessions at the gym and the ways they reach people (README 6.45). Pure: used by the cron, the
 * LINE webhook and the settings page; tests in remind.test.ts.
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export interface NotifyPrefs { day_before: boolean; two_hours: boolean; push: boolean; line: boolean }
export const DEFAULT_PREFS: NotifyPrefs = { day_before: true, two_hours: true, push: true, line: true };
export const prefsOrDefault = (row: Partial<NotifyPrefs> | null | undefined): NotifyPrefs => ({ ...DEFAULT_PREFS, ...(row ?? {}) });

/**
 * The 2-hour reminder: the cron runs every 15 minutes and sends it for sessions starting 30 to 135 minutes from now
 * that haven't had it (a run that's late still catches them; under 30 minutes it would only be noise).
 */
export function soonWindow(now: number) {
  return { from: new Date(now + 30 * 60_000).toISOString(), to: new Date(now + 135 * 60_000).toISOString() };
}

/** prepLine: what to get ready (README 6.59: the trainer's asks for this session, else the usual short line) */
export function soonText(forTrainer: boolean, other: string, when: string, place: string, prepLine = "เตรียมชุด รองเท้า น้ำ") {
  return forTrainer
    ? { title: `อีก 2 ชม. สอน${other}`, body: `${when} ที่ ${place}` }
    : { title: `อีก 2 ชม. เทรนกับ${other}`, body: `${when} ที่ ${place} · ${prepLine} ถึงแล้วสแกน QR ของเทรนเนอร์` };
}

/** LINE says a webhook is theirs with X-Line-Signature = base64(HMAC-SHA256(channel secret, raw body)) */
export function lineSignatureOk(rawBody: string, secret: string, signature: string | null) {
  if (!secret || !signature) return false;
  const want = createHmac("sha256", secret).update(rawBody).digest();
  let got: Buffer;
  try {
    got = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return got.length === want.length && timingSafeEqual(got, want);
}

/** the 6-digit link code in what the person typed to the LINE account ("รหัส 482 913" works too) */
export function lineCodeIn(text: string): string | null {
  const digits = text.replace(/[\s-]/g, "").match(/(?<!\d)\d{6}(?!\d)/);
  return digits ? digits[0] : null;
}

/** a new code to type in LINE: 6 digits, never starting with 0 (people drop it) */
export const newLineCode = (rand?: () => number) => String(100000 + (rand ? Math.floor(rand() * 900000) : randomInt(900000)));

/** a push subscription the browser gave us, checked before it is stored */
// the browsers' push services: the server only ever posts to these (never to an address a user typed)
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/];
export function pushHostOk(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}
export function pushSubOk(x: unknown): x is { endpoint: string; keys: { p256dh: string; auth: string } } {
  const s = x as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  return !!s && typeof s.endpoint === "string" && /^https:\/\/[^\s]{8,990}$/.test(s.endpoint) && pushHostOk(s.endpoint)
    && typeof s.keys?.p256dh === "string" && /^[A-Za-z0-9_-]{40,200}$/.test(s.keys.p256dh)
    && typeof s.keys?.auth === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(s.keys.auth);
}
