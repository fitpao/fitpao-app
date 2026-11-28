/**
 * Content-Security-Policy for pages (set per request in src/proxy.ts).
 *
 * Scripts run only when they carry this request's nonce: Next.js reads the nonce from the request's CSP header and
 * adds it to its own scripts, and 'strict-dynamic' lets those scripts load the rest (page chunks, the Turnstile
 * captcha). An injected <script> or inline handler has no nonce and is refused, which is what stops most XSS.
 * 'self' and the captcha host are only read by old browsers without 'strict-dynamic'.
 * Styles are not limited (the app uses inline style attributes). Every page renders per request (app/layout.tsx)
 * so each one gets a fresh nonce.
 */
export const CAPTCHA_ORIGIN = "https://challenges.cloudflare.com";

export function pageCsp(nonce: string, dev = process.env.NODE_ENV === "development") {
  return [
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${CAPTCHA_ORIGIN}${dev ? " 'unsafe-eval'" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** 128 random bits, base64 (a new one for every page request) */
export function newNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
