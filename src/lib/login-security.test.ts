// Login security (CSP nonce, visitor IP, captcha check, leaked passwords, attempt limits): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { newNonce, pageCsp } from "./csp";
import { authForwarding, clientIp } from "./client-ip";
import { verifyTurnstile } from "./turnstile";
import { pwnedCount } from "./pwned";
import { bucketKey, LIMITS } from "./rate-limit";
import { loginChecks } from "./login-security";

const hdrs = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

test("pages allow only scripts with this request's nonce", () => {
  const a = newNonce(), b = newNonce();
  assert.notEqual(a, b, "a fresh nonce each time");
  assert.ok(/^[A-Za-z0-9+/]{22}==$/.test(a), "128 bits, base64");
  const csp = pageCsp(a, false);
  assert.match(csp, new RegExp(`script-src 'self' 'nonce-${a.replace(/[+/]/g, "\\$&")}' 'strict-dynamic' https://challenges.cloudflare.com;`));
  assert.ok(!csp.includes("unsafe-inline") && !csp.includes("unsafe-eval"), "no inline or eval in production");
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(pageCsp(a, true), /'unsafe-eval'/, "dev needs eval for React's error overlay");
});

test("the visitor's IP comes from the host's forwarded header", () => {
  assert.equal(clientIp(hdrs({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
  assert.equal(clientIp(hdrs({ "x-real-ip": "2001:DB8::1" })), "2001:db8::1");
  assert.equal(clientIp(hdrs({ "x-forwarded-for": "<script>" })), null, "garbage is ignored");
  assert.equal(clientIp(hdrs({})), null);
});

test("IP forwarding to Supabase needs the switch and a new-style secret key", () => {
  const on = { SUPABASE_AUTH_FORWARD_IP: "true", SUPABASE_SECRET_KEY: "sb_secret_abc" };
  assert.deepEqual(authForwarding("203.0.113.7", on), { key: "sb_secret_abc", headers: { "sb-forwarded-for": "203.0.113.7" } });
  assert.equal(authForwarding("203.0.113.7", { ...on, SUPABASE_AUTH_FORWARD_IP: undefined }), null, "off by default");
  assert.equal(authForwarding("203.0.113.7", { ...on, SUPABASE_SECRET_KEY: "eyJhbGciOi.legacy" }), null, "the old service_role key can't forward");
  assert.equal(authForwarding(null, on), null, "no IP, nothing to forward");
});

test("the captcha token is checked with Cloudflare when the app checks it", async () => {
  const seen: string[] = [];
  const cf = (success: boolean, status = 200) => (async (_u: unknown, init?: RequestInit) => {
    seen.push(String(init?.body));
    return new Response(JSON.stringify({ success }), { status });
  }) as typeof fetch;
  assert.equal(await verifyTurnstile("tok", "203.0.113.7", { secret: "s", fetchImpl: cf(true) }), "ok");
  assert.match(seen[0], /secret=s&response=tok&remoteip=203\.0\.113\.7/);
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetchImpl: cf(false) }), "failed");
  assert.equal(await verifyTurnstile(undefined, null, { secret: "s", fetchImpl: cf(true) }), "failed", "no token: fails without asking");
  assert.equal(await verifyTurnstile("tok", null, { secret: "", fetchImpl: cf(true) }), "off", "no secret key: nothing to check");
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetchImpl: cf(true, 500) }), "unreachable");
  const down = (async () => { throw new Error("timeout"); }) as typeof fetch;
  assert.equal(await verifyTurnstile("tok", null, { secret: "s", fetchImpl: down }), "unreachable", "an outage doesn't lock everyone out");
});

test("a leaked password is found by its hash prefix; the password never leaves", async () => {
  // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
  let asked = "";
  const hibp = (async (u: unknown) => {
    asked = String(u);
    return new Response("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\nFFFFF00000000000000000000000000000:0\r\n");
  }) as typeof fetch;
  assert.equal(await pwnedCount("password", hibp), 9545824);
  assert.equal(asked, "https://api.pwnedpasswords.com/range/5BAA6", "only five characters of the hash are sent");
  assert.equal(await pwnedCount("ฟิตเป้า-ม้าลายกินข้าวมันไก่-2569", hibp), 0, "not in the list");
  const down = (async () => new Response("", { status: 503 })) as typeof fetch;
  assert.equal(await pwnedCount("password", down), null, "service down: unknown, allowed");
});

test("attempt buckets hide the IP or email and match however it's typed", () => {
  const k = bucketKey("signin_email", "Max@Example.com ", "secret");
  assert.equal(k, bucketKey("signin_email", "max@example.com", "secret"));
  assert.ok(k.startsWith("signin_email:") && !k.includes("example"), k);
  assert.notEqual(k, bucketKey("signin_email", "max@example.com", "other-secret"), "keyed: can't be reversed without the server secret");
  assert.ok(LIMITS.signin_email.max <= 10 && LIMITS.reset_email.max <= 5, "per-account limits stay tight");
});

test("the admin's login checklist says what is still to set up", () => {
  const none = loginChecks({}, false);
  assert.equal(none.filter((c) => c.state === "warn").length, 3, "captcha, IP forwarding, migration");
  const half = loginChecks({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x", SUPABASE_AUTH_FORWARD_IP: "true", SUPABASE_SECRET_KEY: "sb_secret_x" }, true);
  assert.ok(half.some((c) => c.label === "แอปตรวจช่องยืนยัน" && c.state === "warn"), "forwarding without the Turnstile secret: nobody checks");
  const all = loginChecks({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x", TURNSTILE_SECRET_KEY: "y", SUPABASE_AUTH_FORWARD_IP: "true", SUPABASE_SECRET_KEY: "sb_secret_x" }, true);
  assert.ok(all.every((c) => c.state !== "warn"), JSON.stringify(all.filter((c) => c.state === "warn")));
  assert.ok(all.some((c) => c.label === "Captcha ใน Supabase"), "still reminds to switch on Supabase's captcha (direct API calls)");
  const legacy = loginChecks({ SUPABASE_AUTH_FORWARD_IP: "true", SUPABASE_SECRET_KEY: "eyJ.old" }, true);
  assert.match(legacy.find((c) => c.label === "ส่ง IP ผู้ใช้ให้ Supabase")!.detail, /sb_secret_/);
  const supa = loginChecks({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x" }, true);
  assert.match(supa.find((c) => c.label === "Captcha ใน Supabase")!.detail, /Supabase เป็นคนตรวจ/, "without forwarding Supabase checks it");
  assert.ok(!supa.some((c) => c.label === "แอปตรวจช่องยืนยัน"));
});
