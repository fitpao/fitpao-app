import { createBrowserClient } from "@supabase/ssr";

/** Supabase client ฝั่งเบราว์เซอร์ — ใช้กับ Realtime chat และอัปโหลดไฟล์ตรงเข้า Storage */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
  );
}
