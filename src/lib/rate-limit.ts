import { createHmac } from "node:crypto";

/**
 * Our own limits on sign-in, sign-up, password reset and invite codes, kept in Postgres (rate_hit(), migration
 * 20261124000000_rate_limits.sql) so they hold across every server instance. They sit on top of Supabase Auth's
 * per-IP limits and add per-account ones: guessing one person's password from many addresses still stops.
 * IPs and emails are stored only as keyed hashes, and rows are deleted after a day.
 */
// per-address limits are loose on purpose: Thai mobile networks put many people behind one address (CGNAT), and a
// course or event signs people up together on the venue's wifi. The per-account limits are the tight ones.
export const LIMITS = {
  signin_ip: { max: 30, seconds: 600 }, // sign-in tries from one address in 10 minutes
  signin_email: { max: 8, seconds: 900 }, // sign-in tries at one account in 15 minutes
  signup_ip: { max: 30, seconds: 3600 }, // sign-up tries from one address in an hour
  reset_ip: { max: 20, seconds: 3600 }, // "forgot password" from one address in an hour
  reset_email: { max: 3, seconds: 3600 }, // reset emails to one address in an hour
  password_user: { max: 6, seconds: 3600 }, // password changes by one account in an hour
  join_user: { max: 10, seconds: 3600 }, // invite-code tries by one account in an hour
  stepup_user: { max: 5, seconds: 900 }, // an admin typing their password again (แก้ข้อมูล) in 15 minutes
  line_try: { max: 5, seconds: 900 }, // LINE link codes typed by one LINE account in 15 minutes (README 6.52)
} as const;
export type LimitRule = keyof typeof LIMITS;

export const LIMIT_MESSAGE: Record<"signin" | "signup" | "reset" | "password" | "join", string> = {
  signin: "ลองหลายครั้งเกินไป รอ 15 นาทีแล้วลองใหม่ หรือกด ลืมรหัสผ่าน",
  signup: "สมัครจากเครือข่ายนี้หลายครั้งเกินไป รอสักครู่แล้วลองใหม่",
  reset: "ขอลิงก์บ่อยเกินไป รอสักครู่แล้วลองใหม่",
  password: "เปลี่ยนรหัสผ่านบ่อยเกินไป รอสักครู่แล้วลองใหม่",
  join: "ลองรหัสเชิญหลายครั้งเกินไป รอสักครู่ แล้วตรวจรหัสกับโค้ชอีกครั้ง",
};

/** the bucket name stored in the database: rule + a keyed hash of the IP / email / user id (never the value itself) */
export function bucketKey(rule: LimitRule, value: string, secret: string) {
  return `${rule}:${createHmac("sha256", secret).update(value.trim().toLowerCase()).digest("hex").slice(0, 32)}`;
}
