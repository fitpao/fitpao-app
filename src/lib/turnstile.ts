/**
 * Checking a Cloudflare Turnstile token on our own server (siteverify). Used when sign-in calls go to Supabase with
 * the secret key (IP forwarding on, lib/client-ip.ts), because Supabase skips its own captcha check for those calls.
 * Each token works once: when this checks it, the token must not also be sent to Supabase.
 *
 *  - "off"          TURNSTILE_SECRET_KEY isn't set: nothing to check
 *  - "ok" / "failed" Cloudflare's answer (a missing or garbled token fails)
 *  - "unreachable"  Cloudflare didn't answer in time: let the person through (the rate limits still apply) rather
 *                   than lock everyone out during an outage
 */
export type CaptchaResult = "ok" | "failed" | "off" | "unreachable";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(
  token: string | undefined,
  ip: string | null,
  opts: { secret?: string; fetchImpl?: typeof fetch } = {},
): Promise<CaptchaResult> {
  const secret = opts.secret ?? process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return "off";
  if (!token || token.length > 2048) return "failed";
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await (opts.fetchImpl ?? fetch)(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return "unreachable";
    const data = (await res.json()) as { success?: boolean };
    return data?.success === true ? "ok" : "failed";
  } catch {
    return "unreachable";
  }
}
