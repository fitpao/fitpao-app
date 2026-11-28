import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { newNonce, pageCsp } from "@/lib/csp";

// Next.js 16: ไฟล์ middleware.ts เปลี่ยนชื่อเป็น proxy.ts
// every page gets a fresh nonce: on the request (Next.js adds it to its scripts) and in the response's CSP (lib/csp.ts)
export async function proxy(request: NextRequest) {
  const nonce = newNonce();
  const csp = pageCsp(nonce);
  const response = await updateSession(request, { "x-nonce": nonce, "content-security-policy": csp });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // ข้ามไฟล์ static, รูป, service worker/หน้าออฟไลน์/manifest, webhook ของ payment และ endpoint ระบบ (health / cron / error report ไม่มี cookie ผู้ใช้)
    "/((?!_next/static|_next/image|favicon.ico|api/payments/webhook|api/line/webhook|api/health|api/cron|api/errors|sw\\.js|offline\\.html|offline\\.js|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
