import type { Instrumentation } from "next";
import { cleanPath, reportError } from "@/lib/monitoring";

// server errors (pages, route handlers, server actions, proxy) → Sentry when SENTRY_DSN is set
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  await reportError(err, { path: cleanPath(request.path), method: request.method, route: context.routePath, routeType: context.routeType, digest });
};
