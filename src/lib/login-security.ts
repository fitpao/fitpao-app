import { authForwarding } from "@/lib/client-ip";

/**
 * What the admin sees under หลังบ้าน → สวิตช์ฟีเจอร์ → ความปลอดภัยการล็อกอิน: is the captcha shown and checked, does
 * Supabase limit each visitor (not the server), are our own limits and the leaked-password check working.
 * Read from the server's settings; things only Supabase knows (its captcha switch, HIBP) are shown as reminders.
 */
export interface LoginCheck { label: string; state: "ok" | "warn" | "info"; detail: string }
type Env = Record<string, string | undefined>;

export function loginChecks(env: Env, tableReady: boolean): LoginCheck[] {
  const siteKey = !!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const forwarded = !!authForwarding("127.0.0.1", env);
  const wantsForward = env.SUPABASE_AUTH_FORWARD_IP === "true";
  const out: LoginCheck[] = [];

  out.push(
    siteKey
      ? { label: "ช่องยืนยันว่าไม่ใช่บอท", state: "ok", detail: "แสดงในหน้าสมัคร ล็อกอิน และลืมรหัสผ่าน (Cloudflare Turnstile)" }
      : { label: "ช่องยืนยันว่าไม่ใช่บอท", state: "warn", detail: "ยังไม่ได้ตั้ง NEXT_PUBLIC_TURNSTILE_SITE_KEY บอทสมัครและเดารหัสได้ง่ายขึ้น" },
  );

  if (wantsForward && !forwarded) {
    out.push({ label: "ส่ง IP ผู้ใช้ให้ Supabase", state: "warn", detail: "เปิด SUPABASE_AUTH_FORWARD_IP แล้ว แต่ SUPABASE_SECRET_KEY ยังเป็นคีย์แบบเก่า ต้องเป็น secret key แบบใหม่ (sb_secret_…) จึงจะใช้ได้" });
  } else if (forwarded) {
    out.push({ label: "ส่ง IP ผู้ใช้ให้ Supabase", state: "ok", detail: "Supabase จำกัดการล็อกอิน สมัคร และต่ออายุ session ต่อผู้ใช้แต่ละคน (เปิด IP address forwarding ใน Supabase ด้วย)" });
  } else {
    out.push({ label: "ส่ง IP ผู้ใช้ให้ Supabase", state: "warn", detail: "ยังไม่เปิด Supabase นับทุกคนเป็น IP ของเซิร์ฟเวอร์ ถ้าคนใช้พร้อมกันมาก อาจโดนจำกัดทั้งระบบ" });
  }

  if (siteKey && forwarded) {
    out.push(
      env.TURNSTILE_SECRET_KEY
        ? { label: "แอปตรวจช่องยืนยัน", state: "ok", detail: "เซิร์ฟเวอร์ของแอปตรวจกับ Cloudflare (Supabase ข้ามการตรวจเมื่อเรียกด้วย secret key)" }
        : { label: "แอปตรวจช่องยืนยัน", state: "warn", detail: "ยังไม่ได้ตั้ง TURNSTILE_SECRET_KEY ตอนนี้ไม่มีใครตรวจ ช่องยืนยันขึ้นแต่ไม่มีผล" },
    );
  }
  if (siteKey) {
    out.push({
      label: "Captcha ใน Supabase",
      state: "info",
      detail: forwarded
        ? "เปิด Captcha protection (Turnstile + secret key) ใน Supabase ด้วย กันคนยิง API ของ Supabase ตรงโดยไม่ผ่านแอป"
        : "Supabase เป็นคนตรวจ: ต้องเปิด Captcha protection (Turnstile + secret key) ใน Supabase ไม่งั้นช่องยืนยันไม่มีผล",
    });
  }

  out.push(
    tableReady
      ? { label: "จำกัดจำนวนครั้งของแอป", state: "ok", detail: "ล็อกอิน 8 ครั้ง/บัญชี/15 นาที และ 30 ครั้ง/IP/10 นาที · ลืมรหัส 3 ครั้ง/อีเมล/ชม. · สมัคร เปลี่ยนรหัส รหัสเชิญ" }
      : { label: "จำกัดจำนวนครั้งของแอป", state: "warn", detail: "ยังไม่ได้รัน migration 20261124000000_rate_limits.sql (ตอนนี้ปล่อยผ่านทุกครั้ง)" },
  );
  out.push({ label: "รหัสผ่านที่เคยหลุด", state: "ok", detail: "แอปตรวจกับ Have I Been Pwned ทุกครั้งที่สมัครหรือเปลี่ยนรหัส (ส่งแค่ 5 ตัวแรกของ hash) · Supabase Pro เปิดซ้ำได้อีกชั้น" });
  return out;
}
