// DEMO BUILD ONLY (branch demo-6.63, never main)
import { NextResponse, type NextRequest } from "next/server";

const HOME: Record<string, string> = { client: "/client", trainer: "/trainer", gym: "/gym", provider: "/provider", admin: "/admin" };

export async function GET(request: NextRequest, { params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  const home = HOME[role];
  const res = NextResponse.redirect(new URL(home ?? "/demo", request.url));
  if (home) res.cookies.set("qa_role", role, { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 7 });
  return res;
}
