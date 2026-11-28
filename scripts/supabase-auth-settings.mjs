#!/usr/bin/env node
/**
 * ฟิตเป้า: Supabase Auth security settings through the Supabase Management API (README 6.23).
 * Run it on your own computer. The access token is used for this run only: it never goes into the app, Vercel or GitHub.
 *
 *   1. Supabase → Account (top right) → Access Tokens → Generate new token (give it a name, copy it)
 *   2. Your project ref: the part before .supabase.co in NEXT_PUBLIC_SUPABASE_URL
 *   3. See what would change (nothing is changed):
 *        SUPABASE_ACCESS_TOKEN=sbp_… SUPABASE_PROJECT_REF=abcd1234 node scripts/supabase-auth-settings.mjs
 *   4. Change it:   … node scripts/supabase-auth-settings.mjs --apply
 *   5. Delete the token in Supabase afterwards if you don't need it again.
 *
 * What it sets
 *   - password: at least 8 characters (the app asks the same); no forced symbols (length + the leaked check matter more)
 *   - leaked password protection (Have I Been Pwned): Pro plan and up. On Free, add --no-hibp; the app checks anyway
 *   - captcha: with TURNSTILE_SECRET_KEY=… set, Supabase checks Cloudflare Turnstile on sign-up, sign-in and reset.
 *     Put NEXT_PUBLIC_TURNSTILE_SITE_KEY in Vercel and redeploy FIRST, or nobody can sign in
 *   - --forward: IP address forwarding, so Supabase limits each visitor rather than the app's server
 *     (then set SUPABASE_AUTH_FORWARD_IP=true and TURNSTILE_SECRET_KEY in Vercel too)
 *   - the per-IP limits stay at Supabase's defaults (30 sign-ins/sign-ups per 5 minutes per IP): Thai mobile networks
 *     share addresses, and the app adds its own per-account limits
 */
const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const token = process.env.SUPABASE_ACCESS_TOKEN ?? "";
const ref = process.env.SUPABASE_PROJECT_REF ?? "";
const api = process.env.SUPABASE_API_URL ?? "https://api.supabase.com";
const captchaSecret = process.env.TURNSTILE_SECRET_KEY ?? "";

if (!token || !/^[a-z0-9]{10,40}$/.test(ref)) {
  console.error("Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF (see the top of this file).");
  process.exit(1);
}

const url = `${api}/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

// one change per group, so a plan limit on one (leaked passwords on Free) doesn't stop the rest
const groups = [
  { name: "password length", body: { password_min_length: 8 } },
  ...(args.has("--no-hibp") ? [] : [{ name: "leaked password protection (Pro plan)", body: { password_hibp_enabled: true } }]),
  ...(captchaSecret ? [{ name: "captcha (Turnstile)", body: { security_captcha_enabled: true, security_captcha_provider: "turnstile", security_captcha_secret: captchaSecret } }] : []),
  ...(args.has("--forward") ? [{ name: "IP address forwarding", body: { security_sb_forwarded_for_enabled: true } }] : []),
];
const SHOW = [
  "password_min_length", "password_required_characters", "password_hibp_enabled",
  "security_captcha_enabled", "security_captcha_provider", "security_sb_forwarded_for_enabled",
  "rate_limit_otp", "rate_limit_verify", "rate_limit_token_refresh", "rate_limit_email_sent",
];
const show = (v) => (v === undefined ? "(not reported)" : JSON.stringify(v));

const res = await fetch(url, { headers });
if (!res.ok) {
  console.error(`Couldn't read the settings (${res.status}). Check the token and the project ref.`);
  process.exit(1);
}
const now = await res.json();
console.log("Now:");
for (const k of SHOW) console.log(`  ${k.padEnd(36)} ${show(now[k])}`);
if (!captchaSecret) console.log("\n(TURNSTILE_SECRET_KEY not given: captcha left as it is)");

let failed = 0;
console.log(apply ? "\nChanging:" : "\nWould change (add --apply to do it):");
for (const g of groups) {
  const diff = Object.entries(g.body).filter(([k, v]) => now[k] !== v);
  if (!diff.length) { console.log(`  ✓ ${g.name}: already set`); continue; }
  const label = diff.map(([k, v]) => `${k} → ${k.endsWith("secret") ? "(hidden)" : JSON.stringify(v)}`).join(", ");
  if (!apply) { console.log(`  • ${g.name}: ${label}`); continue; }
  const r = await fetch(url, { method: "PATCH", headers, body: JSON.stringify(g.body) });
  if (r.ok) console.log(`  ✓ ${g.name}: ${label}`);
  else {
    failed++;
    const why = (await r.text()).slice(0, 200).replace(captchaSecret || "\u0000", "(hidden)");
    console.log(`  ✗ ${g.name}: ${r.status} ${why}${g.body.password_hibp_enabled ? "  ← needs the Pro plan; run again with --no-hibp" : ""}`);
  }
}
process.exit(failed ? 1 : 0);
