import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createAuthClient } from "@/lib/supabase/server";
import { safePath } from "@/lib/safe-path";
import { connectOnJoin } from "@/lib/seats";

// ลิงก์จากอีเมล (ยืนยันอีเมล / ตั้งรหัสผ่านใหม่): รองรับทั้งแบบ ?code= (PKCE ค่าเริ่มต้น) และ ?token_hash=&type= (email template แบบกำหนดเอง)
// ?next= ส่งต่อไปหน้าที่ต้องการหลังยืนยัน (เฉพาะ path ในเว็บนี้)
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const recovery = type === "recovery" || searchParams.get("next") === "/reset-password";
  const next = safePath(searchParams.get("next")) ?? (recovery ? "/reset-password" : "/");
  const { supabase } = await createAuthClient();

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  }

  // signed up with a coach's invite link (README 6.68; nothing while trainer_v2 is off): connect the coach's own client
  if (ok && !recovery) {
    const { data } = await supabase.auth.getUser();
    if (data.user) await connectOnJoin(data.user.id).catch((e) => console.error("[seats] signup", e));
  }

  const fail = recovery ? "/forgot-password?error=link" : "/login?error=confirm";
  return NextResponse.redirect(new URL(ok ? next : fail, origin));
}
