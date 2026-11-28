import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authForwarding, clientIp } from "@/lib/client-ip";

const PROTECTED_PREFIXES = ["/client", "/trainer", "/admin", "/pending", "/suspended", "/account", "/legal/accept", "/receipt", "/gym", "/provider", "/pay", "/onsite/checkin"];
const AUTH_PAGES = ["/login", "/register", "/forgot-password"];

/**
 * รีเฟรช session ทุก request และกันหน้า dashboard จากผู้ที่ยังไม่ล็อกอิน
 * extraRequestHeaders go to the page (the CSP nonce from src/proxy.ts)
 */
export async function updateSession(request: NextRequest, extraRequestHeaders: Record<string, string> = {}) {
  const next = () => {
    const headers = new Headers(request.headers);
    for (const [k, v] of Object.entries(extraRequestHeaders)) headers.set(k, v);
    return NextResponse.next({ request: { headers } });
  };
  let response = next();

  // token refreshes count against the visitor's IP, not the server's, when forwarding is on (lib/client-ip.ts)
  const fwd = authForwarding(clientIp(request.headers));
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    fwd?.key ?? (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {
      ...(fwd ? { global: { headers: fwd.headers } } : {}),
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = next();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // ห้ามมีโค้ดคั่นระหว่าง createServerClient กับ getClaims — ไม่งั้น session อาจหลุดแบบสุ่ม
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;

  if (!isLoggedIn && PROTECTED_PREFIXES.some((p) => path.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (isLoggedIn && AUTH_PAGES.includes(path)) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // การเช็ค role (trainer/client/admin) ทำใน layout ของแต่ละโซน + RLS ในฐานข้อมูล
  return response;
}
