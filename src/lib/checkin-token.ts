import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The QR on a partner gym's counter screen (server only: uses the gym's checkin_secret, which no browser reads).
 * It changes every minute, so a photo of it sent to a friend stops working within TOKEN_MINUTES; the client's phone
 * opens /client/quests/in/{token} and confirms. Tested in checkin-token.test.ts.
 */
export const TOKEN_MINUTES = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sign = (secret: string, gymId: string, minute: number) =>
  createHmac("sha256", secret).update(`${gymId}.${minute}`).digest("base64url").slice(0, 16);

export function checkinToken(gymId: string, secret: string, now = Date.now()) {
  const minute = Math.floor(now / 60_000);
  return `${gymId}.${minute.toString(36)}.${sign(secret, gymId, minute)}`;
}

/** the parts of a token (before the gym's secret is looked up), or null if it isn't one */
export function readCheckinToken(token: string) {
  let raw: string;
  try { raw = decodeURIComponent(token); } catch { return null; } // a broken %-escape in a typed or pasted link
  const [gymId, m, sig, ...rest] = raw.split(".");
  if (rest.length || !gymId || !UUID.test(gymId) || !/^[0-9a-z]{1,10}$/.test(m ?? "") || !/^[A-Za-z0-9_-]{16}$/.test(sig ?? "")) return null;
  return { gymId: gymId.toLowerCase(), minute: parseInt(m, 36), sig };
}

export function verifyCheckinToken(t: { gymId: string; minute: number; sig: string }, secret: string, now = Date.now()): "ok" | "expired" | "bad" {
  const want = Buffer.from(sign(secret, t.gymId, t.minute));
  const got = Buffer.from(t.sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return "bad";
  const age = Math.floor(now / 60_000) - t.minute;
  return age < -1 || age >= TOKEN_MINUTES ? "expired" : "ok";
}
