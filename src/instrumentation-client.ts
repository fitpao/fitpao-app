import { reportClientError } from "@/lib/report-client";

// uncaught browser errors and rejected promises → /api/errors → Sentry (only when SENTRY_DSN is set on the server)
try {
  window.addEventListener("error", (event) => reportClientError(event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => reportClientError(event.reason));
} catch {
  // never block the app
}
