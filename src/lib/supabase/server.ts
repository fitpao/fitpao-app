import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { authForwarding, clientIp } from "@/lib/client-ip";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

/** Supabase client สำหรับ Server Components, Server Actions และ Route Handlers (ทำงานตามสิทธิ์ผู้ใช้ + RLS) */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // ถูกเรียกจาก Server Component ซึ่งเขียน cookie ไม่ได้ — proxy.ts รีเฟรช session ให้แล้ว
        }
      },
    },
  });
}

/**
 * For Supabase Auth calls only (sign-in, sign-up, password reset, email links, password change, sign-out) — never for
 * data. With IP forwarding on (lib/client-ip.ts) it uses the secret key and sends the visitor's IP, so Supabase rate
 * limits each visitor rather than this server; `forwarded` tells the caller to check the captcha itself.
 */
export async function createAuthClient() {
  const cookieStore = await cookies();
  const fwd = authForwarding(clientIp(await headers()));
  const supabase = createServerClient(supabaseUrl(), fwd?.key ?? supabasePublishableKey(), {
    ...(fwd ? { global: { headers: fwd.headers } } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // called from a Server Component: proxy.ts refreshes the session instead
        }
      },
    },
  });
  return { supabase, forwarded: !!fwd };
}
