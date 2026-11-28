import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/env";

/**
 * Client ที่ใช้ secret key — ข้าม RLS ทั้งหมด
 * ใช้เฉพาะงานที่ผู้ใช้ห้ามทำเอง เช่น สร้าง/อัปเดต subscription และ payment จาก webhook
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing SUPABASE_SECRET_KEY (server-only).");
  return createClient(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
