import { NextResponse } from "next/server";
import { cleanPath, reportError } from "@/lib/monitoring";

// errors from the browser (components/error-reporter.tsx) → Sentry; small bodies only, a few per minute per visitor
const recent = new Map<string, number[]>();

export async function POST(request: Request) {
  if (!process.env.SENTRY_DSN) return new NextResponse(null, { status: 204 });
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 5) return new NextResponse(null, { status: 429 });
  recent.set(ip, [...hits, now]);
  if (recent.size > 5000) recent.clear();

  const text = await request.text();
  if (text.length > 8000) return new NextResponse(null, { status: 413 });
  let b: { message?: unknown; stack?: unknown; path?: unknown; digest?: unknown } = {};
  try {
    b = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const e = new Error(String(b.message ?? "browser error").slice(0, 500));
  e.stack = typeof b.stack === "string" ? b.stack.slice(0, 3000) : undefined;
  await reportError(e, { path: cleanPath(typeof b.path === "string" ? b.path : ""), digest: typeof b.digest === "string" ? b.digest.slice(0, 40) : undefined }, "browser");
  return new NextResponse(null, { status: 204 });
}
