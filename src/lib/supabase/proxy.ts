// DEMO BUILD ONLY (branch demo-6.63, never main)
import { NextResponse, type NextRequest } from "next/server";
const PROTECTED_PREFIXES = ["/client", "/trainer", "/admin", "/pending", "/suspended", "/account", "/legal/accept", "/receipt", "/gym", "/provider", "/pay", "/onsite/checkin"];
export async function updateSession(request: NextRequest, extra: Record<string, string> = {}) {
  const headers = new Headers(request.headers);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  const path = request.nextUrl.pathname;
  const signedIn = !!request.cookies.get("qa_role");
  if ((!signedIn && PROTECTED_PREFIXES.some((p) => path.startsWith(p))) || path === "/login" || path === "/register") {
    const url = request.nextUrl.clone(); url.pathname = "/demo"; url.search = ""; return NextResponse.redirect(url);
  }
  return NextResponse.next({ request: { headers } });
}
