/**
 * The visitor's IP address, and telling Supabase Auth about it.
 *
 * On Vercel the platform overwrites x-forwarded-for with the real client address, so it can't be faked there. Behind
 * another host or proxy, make sure it does the same before trusting the per-IP limits.
 */
type HeaderBag = { get(name: string): string | null };

export function clientIp(h: HeaderBag): string | null {
  const raw = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "";
  return /^[0-9a-f.:]{3,45}$/i.test(raw) ? raw.toLowerCase() : null;
}

/**
 * Supabase Auth limits sign-ins, sign-ups, password resets and token refreshes per IP. This app makes those calls from
 * its server, so Supabase would count every visitor as the server's address. With SUPABASE_AUTH_FORWARD_IP=true and a
 * new-style secret key (sb_secret_…), auth calls carry the visitor's IP in sb-forwarded-for and Supabase limits each
 * visitor separately (also turn on Authentication → Rate Limits → IP address forwarding in Supabase).
 *
 * Supabase doesn't ask for a captcha on calls made with a secret key, so when this is on the app checks the Turnstile
 * token itself (lib/turnstile.ts, needs TURNSTILE_SECRET_KEY). Off (null): the publishable key, Supabase checks it.
 */
export function authForwarding(ip: string | null, env: Record<string, string | undefined> = process.env): { key: string; headers: Record<string, string> } | null {
  const key = env.SUPABASE_SECRET_KEY ?? "";
  if (env.SUPABASE_AUTH_FORWARD_IP !== "true" || !key.startsWith("sb_secret_") || !ip) return null;
  return { key, headers: { "sb-forwarded-for": ip } };
}
