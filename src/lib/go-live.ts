/**
 * ความพร้อมขึ้นระบบจริง (README 6.57): what the admin sees at the top of หลังบ้าน → สวิตช์ฟีเจอร์ before and after the
 * production deploy. Read from the server's settings only: it says whether a value is set, never the value.
 */
export interface GoLiveCheck { label: string; state: "ok" | "warn" | "info"; detail: string }
type Env = Record<string, string | undefined>;

const set = (env: Env, ...keys: string[]) => keys.every((k) => !!env[k]?.trim());
const missing = (env: Env, ...keys: string[]) => keys.filter((k) => !env[k]?.trim());

/** dbLatest: the newest migration (20261218000000_bank_transfer.sql) has been run · transferAccount: the account to pay to is set */
export function goLiveChecks(env: Env, dbLatest: boolean, transferAccount = dbLatest): GoLiveCheck[] {
  const out: GoLiveCheck[] = [];

  out.push(
    dbLatest
      ? { label: "ฐานข้อมูล", state: "ok", detail: "รัน migration ครบถึงไฟล์ล่าสุด (20261218000000_bank_transfer.sql)" }
      : { label: "ฐานข้อมูล", state: "warn", detail: "ยังรัน migration ไม่ครบ: เปิด supabase/check_migrations.sql ใน SQL Editor แล้วรันไฟล์ที่ขึ้น false ตามลำดับ" },
  );

  const site = env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
  out.push(
    /^https:\/\//.test(site) && !/localhost|127\.0\.0\.1/.test(site)
      ? { label: "ที่อยู่เว็บ", state: "ok", detail: `ลิงก์ในอีเมล QR และ LINE ชี้ไปที่ ${site.replace(/\/+$/, "")}` }
      : { label: "ที่อยู่เว็บ", state: "warn", detail: "ตั้ง NEXT_PUBLIC_SITE_URL เป็นโดเมนจริงที่ขึ้นต้น https:// (ใช้ในลิงก์อีเมล QR และ LINE)" },
  );

  const provider = (env.PAYMENT_PROVIDER ?? "mock").trim();
  // the first phase takes money by transfer or QR (README 6.63); Beam is the next phase
  if (provider === "transfer") {
    out.push(transferAccount
      ? { label: "รับเงิน (โอน/QR)", state: "ok", detail: "ลูกค้าโอนหรือสแกน QR แล้วแนบสลิป · ตรวจสลิปที่ หลังบ้าน → รับโอนเงิน ทุกวัน · Beam เป็นเฟสต่อไป" }
      : { label: "รับเงิน (โอน/QR)", state: "warn", detail: "ยังไม่มีบัญชีรับเงิน: รัน 20261218000000_bank_transfer.sql แล้วตรวจบัญชีที่ หลังบ้าน → รับโอนเงิน" });
  } else if (provider === "beam") {
    const keys = missing(env, "BEAM_MERCHANT_ID", "BEAM_API_KEY", "BEAM_WEBHOOK_SECRET");
    if (keys.length) out.push({ label: "รับเงิน (Beam)", state: "warn", detail: `ยังไม่ได้ตั้ง ${keys.join(", ")}` });
    else if (env.BEAM_ENV?.trim() !== "production") out.push({ label: "รับเงิน (Beam)", state: "warn", detail: "ยังเป็น playground (เงินทดสอบ) เปลี่ยน BEAM_ENV=production พร้อมคีย์และ webhook ชุด production" });
    else out.push({ label: "รับเงิน (Beam)", state: "ok", detail: "รับเงินจริงผ่าน Beam · ลองจ่ายจริงยอดเล็ก ๆ และคืนเงิน 1 รายการหลังขึ้นระบบ" });
  } else if (provider === "mock") {
    out.push({ label: "รับเงิน", state: "warn", detail: env.ALLOW_MOCK_PAYMENTS === "true" ? "เปิดโหมดจ่ายเงินจำลองไว้ (ALLOW_MOCK_PAYMENTS=true) ลูกค้ากดจ่ายสำเร็จเองได้ ห้ามใช้กับเว็บจริง" : "ยังเป็นโหมดจำลอง ตั้ง PAYMENT_PROVIDER=transfer (โอน/QR) หรือ beam" });
  } else {
    out.push({ label: "รับเงิน", state: "info", detail: `ใช้ ${provider} (เฟสแรกตกลงใช้โอน/QR: PAYMENT_PROVIDER=transfer)` });
  }

  out.push(
    set(env, "BANK_ACCOUNT_KEY")
      ? { label: "เลขบัญชีเข้ารหัส", state: "ok", detail: "แอดมินเปิดดูเลขบัญชีเต็มของเทรนเนอร์และยิมเพื่อโอนเงินได้ (บันทึกทุกครั้ง)" }
      : { label: "เลขบัญชีเข้ารหัส", state: "warn", detail: "ยังไม่ได้ตั้ง BANK_ACCOUNT_KEY เทรนเนอร์และยิมเพิ่มบัญชีรับเงินไม่ได้ แอดมินโอนเงินไม่ได้" },
  );
  out.push(
    set(env, "CRON_SECRET")
      ? { label: "งานตั้งเวลา", state: "ok", detail: "ปิดแพ็กหมดอายุทุกวัน · เตือนก่อนนัด (ทุก 15 นาทีต้องใช้ Vercel Pro หรือตัวตั้งเวลาภายนอก)" }
      : { label: "งานตั้งเวลา", state: "warn", detail: "ยังไม่ได้ตั้ง CRON_SECRET งานรายวันและเตือนก่อนนัดจะไม่ทำงาน" },
  );
  out.push(
    set(env, "RESEND_API_KEY", "EMAIL_FROM")
      ? { label: "อีเมล", state: "ok", detail: `ส่งจาก ${env.EMAIL_FROM}` }
      : { label: "อีเมล", state: "warn", detail: `ยังไม่ได้ตั้ง ${missing(env, "RESEND_API_KEY", "EMAIL_FROM").join(", ")} อีเมลแจ้งเตือนและใบเสร็จจะไม่ถูกส่ง` },
  );
  const biz = missing(env, "BUSINESS_NAME", "BUSINESS_ADDRESS", "BUSINESS_TAX_ID", "CONTACT_EMAIL", "DPO_EMAIL");
  out.push(
    biz.length
      ? { label: "ข้อมูลบริษัท", state: "warn", detail: `ยังไม่ได้ตั้ง ${biz.join(", ")} (ใช้ในใบเสร็จและเอกสารกฎหมาย ต้อง redeploy หลังตั้ง)` }
      : { label: "ข้อมูลบริษัท", state: "ok", detail: `${env.BUSINESS_NAME} · ใบเสร็จและเอกสารกฎหมายใช้ข้อมูลนี้` },
  );
  out.push(
    set(env, "SENTRY_DSN")
      ? { label: "แจ้งข้อผิดพลาด", state: "ok", detail: "ข้อผิดพลาดบนเว็บจริงส่งเข้า Sentry" }
      : { label: "แจ้งข้อผิดพลาด", state: "warn", detail: "ยังไม่ได้ตั้ง SENTRY_DSN ถ้าเว็บจริงพัง ทีมจะไม่รู้จนกว่าลูกค้าแจ้ง" },
  );
  out.push(
    set(env, "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY")
      ? { label: "แจ้งเตือนบนมือถือ", state: "ok", detail: set(env, "LINE_CHANNEL_ACCESS_TOKEN", "LINE_CHANNEL_SECRET") ? "แจ้งเตือนผ่านแอปและ LINE" : "แจ้งเตือนผ่านแอป (ยังไม่ได้ต่อ LINE)" }
      : { label: "แจ้งเตือนบนมือถือ", state: "info", detail: "ไม่บังคับ: ตั้ง VAPID (และ LINE) เพื่อเตือนก่อนนัดบนมือถือ" },
  );
  return out;
}
