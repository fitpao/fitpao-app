"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { createAuthClient, createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserId, homePathFor } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { verifyTurnstile } from "@/lib/turnstile";
import { pwnedCount, PWNED_ERROR } from "@/lib/pwned";
import { LIMIT_MESSAGE } from "@/lib/rate-limit";
import { overLimit } from "@/lib/rate-limit-db";
import { siteUrl } from "@/lib/env";
import { firstIssue } from "@/lib/validators";
import { safePath } from "@/lib/safe-path";
import { consentItem, signupDocs, signupField, LEGAL } from "@/lib/legal";
import { userAgent } from "@/lib/request";
import type { UserRole } from "@/types/db";
import { connectOnJoin } from "@/lib/seats";

export type FormState = { error?: string; message?: string } | undefined;

const safeNext = (next: FormDataEntryValue | null) => safePath(next);

/** Turnstile token from components/auth/captcha.tsx (undefined when the captcha is not set up) */
const captchaToken = (formData: FormData) => String(formData.get("cf-turnstile-response") ?? "") || undefined;
const CAPTCHA_ERROR = "ยืนยันว่าไม่ใช่บอทไม่สำเร็จ กดช่องยืนยันอีกครั้งแล้วลองใหม่";
const WEAK_ERROR = "รหัสผ่านนี้ไม่ปลอดภัยพอ (สั้นไป หรือเคยหลุดในเหตุข้อมูลรั่ว) ตั้งรหัสใหม่ที่ยาวขึ้นและไม่เคยใช้ที่อื่น";
const visitorIp = async () => clientIp(await headers());

/**
 * The captcha token for an Auth call. With IP forwarding on (lib/client-ip.ts) Supabase skips its own captcha check,
 * so it is checked here and not sent on (a token works once). Otherwise it goes to Supabase, which checks it.
 */
async function captcha(formData: FormData, forwarded: boolean, ip: string | null): Promise<{ token?: string; error?: string }> {
  const token = captchaToken(formData);
  if (!forwarded) return { token };
  return (await verifyTurnstile(token, ip)) === "failed" ? { error: CAPTCHA_ERROR } : {};
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "กรอกอีเมลและรหัสผ่าน" };

  // tries per address and per account (guessing one person's password from many addresses still stops)
  const ip = await visitorIp();
  if (await overLimit([["signin_ip", ip], ["signin_email", email]])) return { error: LIMIT_MESSAGE.signin };
  const { supabase, forwarded } = await createAuthClient();
  const check = await captcha(formData, forwarded, ip);
  if (check.error) return { error: check.error };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken: check.token } });
  if (error || !data.user) {
    return {
      error:
        error?.code === "captcha_failed"
          ? CAPTCHA_ERROR
          : error?.code === "over_request_rate_limit" || error?.status === 429
            ? "ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่ หรือกด ลืมรหัสผ่าน"
            : error?.code === "email_not_confirmed"
          ? "ยังไม่ได้ยืนยันอีเมล — เปิดลิงก์ในอีเมลก่อน"
          : error?.code === "user_banned"
            ? "บัญชีนี้ถูกระงับ ติดต่อผู้ดูแลระบบ"
            : "อีเมลหรือรหัสผ่านไม่ถูกต้อง",
    };
  }

  // where to go next: read with the server key for the account Supabase just signed in (the client above is for Auth only)
  const db = createAdminClient();
  const { data: profile } = await db.from("profiles").select("role").eq("id", data.user.id).single();
  const role = (profile?.role as UserRole) ?? "client";
  // a gym owner or front desk with a plain account lands on the gym counter (trainers keep their own home)
  const atGym = role === "client" && !!(await db.from("gym_staff").select("gym_id").eq("profile_id", data.user.id).limit(1).maybeSingle()).data;
  redirect(safeNext(formData.get("next")) ?? (atGym ? "/gym" : homePathFor(role)));
}

const signUpSchema = z.object({
  role: z.enum(["trainer", "client"], { error: "เลือกประเภทบัญชี" }),
  full_name: z.string().trim().min(2, "กรอกชื่อ-นามสกุล").max(80, "ชื่อยาวเกิน 80 ตัวอักษร"),
  email: z.email("อีเมลไม่ถูกต้อง"),
  password: z.string().min(8, "รหัสผ่านอย่างน้อย 8 ตัวอักษร").max(72, "รหัสผ่านยาวเกิน 72 ตัวอักษร"),
  invite_code: z.string().trim().max(12).optional(),
});

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { role, full_name, email, password, invite_code } = parsed.data;

  // every document for the role is shown in full on the form, each with its own box (lib/legal.ts signupDocs)
  const docs = signupDocs(role);
  const missing = docs.find((d) => d.required && formData.get(signupField(d.kind)) !== "on");
  if (missing) return { error: `ติ๊กยอมรับ${LEGAL[missing.kind].title}ก่อนสมัคร` };
  const legal = docs.filter((d) => formData.get(signupField(d.kind)) === "on").map((d) => consentItem(d.kind)).join(",");

  // a code that cannot link (mistyped, coach not approved yet, or suspended) is reported now instead of silently ignored
  const ip = await visitorIp();
  if (await overLimit([["signup_ip", ip]])) return { error: LIMIT_MESSAGE.signup };
  // a password already in a breach list is the first one attackers try
  if (((await pwnedCount(password)) ?? 0) > 0) return { error: PWNED_ERROR };

  const code = role === "client" ? invite_code?.trim().toUpperCase() : undefined;
  if (code) {
    const { data: coach } = await createAdminClient()
      .from("profiles").select("id").eq("invite_code", code).eq("role", "trainer").is("suspended_at", null).not("approved_at", "is", null).maybeSingle();
    if (!coach) return { error: "รหัสเชิญนี้ยังใช้ไม่ได้ ตรวจรหัสกับโค้ชอีกครั้ง หรือเว้นว่างไว้แล้วกรอกทีหลังได้" };
  }

  const { supabase, forwarded } = await createAuthClient();
  const check = await captcha(formData, forwarded, ip);
  if (check.error) return { error: check.error };
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // trigger handle_new_user() อ่านค่าเหล่านี้ไปสร้าง profile + ผูกเทรนเนอร์ + บันทึกการยอมรับเอกสาร (เวอร์ชันและเวลา)
      data: { role, full_name, invite_code: code, legal, ua: await userAgent() },
      emailRedirectTo: `${siteUrl()}/auth/confirm`,
      captchaToken: check.token,
    },
  });
  if (error) {
    return {
      error:
        error.code === "user_already_exists"
          ? "อีเมลนี้มีบัญชีแล้ว"
          : error.code === "captcha_failed"
            ? CAPTCHA_ERROR
            : error.code === "weak_password"
              ? WEAK_ERROR
              : error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit" || error.status === 429
                ? LIMIT_MESSAGE.signup
                : error.message,
    };
  }

  // ถ้าปิด "Confirm email" ใน Supabase จะได้ session ทันที (เทรนเนอร์ไปหน้ารออนุมัติ)
  if (data.session) redirect(homePathFor(role));
  return {
    message:
      role === "trainer"
        ? `ส่งลิงก์ยืนยันไปที่ ${email} แล้ว เปิดลิงก์แล้วกรอกใบสมัครสั้น ๆ ผู้ดูแลจะตรวจและอนุมัติบัญชีเทรนเนอร์ก่อนรับลูกค้า`
        : `ส่งลิงก์ยืนยันไปที่ ${email} แล้ว เปิดลิงก์เพื่อเริ่มใช้งาน`,
  };
}

/** Forgot password: always the same answer, so the form cannot be used to find out who has an account */
export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!z.email().safeParse(email).success) return { error: "อีเมลไม่ถูกต้อง" };
  const ip = await visitorIp();
  if (await overLimit([["reset_ip", ip], ["reset_email", email]])) return { error: LIMIT_MESSAGE.reset };
  const { supabase, forwarded } = await createAuthClient();
  const check = await captcha(formData, forwarded, ip);
  if (check.error) return { error: check.error };
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl()}/auth/confirm?next=/reset-password`,
    captchaToken: check.token,
  });
  if (error?.code === "captcha_failed") return { error: CAPTCHA_ERROR };
  if (error?.code === "over_email_send_rate_limit" || error?.status === 429) return { error: LIMIT_MESSAGE.reset };
  return { message: `ถ้ามีบัญชีที่ใช้ ${email} เราส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว ลิงก์ใช้ได้ครั้งเดียวและหมดอายุใน 1 ชั่วโมง` };
}

const newPasswordSchema = z
  .object({
    password: z.string().min(8, "รหัสผ่านอย่างน้อย 8 ตัวอักษร").max(72, "รหัสผ่านยาวเกิน 72 ตัวอักษร"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { error: "รหัสผ่านสองช่องไม่ตรงกัน", path: ["confirm"] });

/** /reset-password: the session comes from the email link (or the account page for a signed-in user) */
export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { supabase } = await createAuthClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return { error: "ลิงก์หมดอายุแล้ว ขอลิงก์ตั้งรหัสใหม่อีกครั้ง" };
  if (await overLimit([["password_user", userId]])) return { error: LIMIT_MESSAGE.password };
  if (((await pwnedCount(parsed.data.password)) ?? 0) > 0) return { error: PWNED_ERROR };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return {
      error: error.code === "same_password" ? "รหัสใหม่ต้องไม่ซ้ำรหัสเดิม" : error.code === "weak_password" ? WEAK_ERROR : error.message,
    };
  }
  redirect("/reset-password?done=1");
}

export async function signOut() {
  const { supabase } = await createAuthClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function joinTrainer(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = String(formData.get("code") ?? "").trim();
  if (code.length < 4) return { error: "กรอกรหัสเชิญจากเทรนเนอร์" };
  if (await overLimit([["join_user", await getUserId()]])) return { error: LIMIT_MESSAGE.join };
  const supabase = await createClient();
  const { error } = await supabase.rpc("join_trainer", { p_code: code });
  if (error) return { error: error.message };
  // สมาชิกเทรนเนอร์ V2 (README 6.68; nothing while that switch is off): the coach's own client gets a connected seat
  const byo = await connectOnJoin((await getUserId())!).catch((e) => { console.error("[seats] join", e); return null; });
  revalidatePath("/client", "layout");
  return { message: byo ? `เชื่อมกับเทรนเนอร์แล้ว · ${byo}` : "เชื่อมกับเทรนเนอร์แล้ว" };
}
