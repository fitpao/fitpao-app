/** browser → /api/errors (which forwards to Sentry when SENTRY_DSN is set). Never throws. */
export function reportClientError(err: unknown) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    const body = JSON.stringify({
      message: e.message.slice(0, 500),
      stack: e.stack?.slice(0, 3000),
      path: window.location.pathname,
      digest: typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined,
    });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/errors", new Blob([body], { type: "application/json" }));
    else void fetch("/api/errors", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } });
  } catch {
    // reporting must never break the page
  }
}
