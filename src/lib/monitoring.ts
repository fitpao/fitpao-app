/**
 * Error reporting to Sentry without the SDK: one HTTPS call to the project's envelope endpoint.
 * Set SENTRY_DSN (server-only) to turn it on. Never sends cookies, headers, query strings or form data,
 * so tokens in links (?code=, ?token_hash=) and health data do not leave the app.
 */
type Extra = Record<string, string | number | boolean | null | undefined>;

export function parseDsn(dsn: string | undefined) {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\/+|\/+$/g, "");
    if (!u.username || !project) return null;
    return { key: u.username, url: `${u.protocol}//${u.host}/api/${project}/envelope/` };
  } catch {
    return null;
  }
}

/** a path with the query string and anything that looks like a long token removed */
export const cleanPath = (p: string | undefined) => (p ?? "").split(/[?#]/)[0].replace(/[A-Za-z0-9_-]{40,}/g, "[token]").slice(0, 200);

export async function reportError(err: unknown, extra: Extra = {}, source: "server" | "browser" = "server") {
  const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown error");
  console.error(`[${source} error]`, e.message, extra);
  const dsn = parseDsn(process.env.SENTRY_DSN);
  if (!dsn) return;
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
    tags: { source, ...(extra.routeType ? { route_type: String(extra.routeType) } : {}) },
    extra: { ...extra, stack: e.stack?.slice(0, 4000) },
    exception: { values: [{ type: e.name, value: e.message.slice(0, 1000) }] },
  };
  const body = `${JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}`;
  try {
    await fetch(dsn.url, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=fitpao/1.0` },
      body,
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // reporting must never break the page
  }
}
