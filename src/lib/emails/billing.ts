// Billing emails (pure: unit tested in launch.test.ts). Same look as trainer-approved.ts:
// orange button with white label, navy text, PNG logo because most mail apps block SVG.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const baht = (satang: number) => `${(satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} บาท`;
const thDate = (iso: string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

function layout({ site, heading, rows, button, footer }: { site: string; heading: string; rows: string[]; button: { href: string; label: string }; footer: string }) {
  return `<!doctype html><html lang="th"><body style="margin:0;background:#f8f7fc;font-family:Arial,'Noto Sans Thai',sans-serif;color:#17172b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2dcef;border-top:4px solid #7047eb;border-radius:16px">
<tr><td style="padding:24px 24px 8px"><img src="${esc(`${site}/brand/logo-email.png`)}" width="180" height="59" alt="ฟิตเป้า (fitpao)" style="display:block;border:0;font-size:20px;font-weight:700;color:#17172b"></td></tr>
<tr><td style="padding:8px 24px;font-size:16px;line-height:1.6">
<p style="margin:0 0 16px;font-size:18px;font-weight:700">${esc(heading)}</p>
${rows.join("\n")}
<p style="margin:20px 0"><a href="${esc(button.href)}" style="display:inline-block;background:#7047eb;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:700">${esc(button.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 24px 24px;border-top:1px solid #e2dcef;color:#625d78;font-size:12px"><strong style="color:#321574">ฟิตเป้า</strong> · ฟิตตรงเป้า ก้าวไปด้วยกัน<br>${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (html: string) => `<p style="margin:0 0 12px">${html}</p>`;
const line = (label: string, value: string) =>
  `<tr><td style="padding:6px 0;color:#625d78;font-size:14px">${esc(label)}</td><td style="padding:6px 0;text-align:right;font-size:14px">${esc(value)}</td></tr>`;

export interface PaymentEmailInput {
  name: string;
  siteUrl: string;
  paymentId: string;
  receiptNo: string | null;
  packageName: string;
  amountSatang: number;
  paidAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  upgrade: boolean;
}

export function paymentSuccessEmail(i: PaymentEmailInput) {
  const site = i.siteUrl.replace(/\/+$/, "");
  const who = i.name.trim() || "ลูกค้า";
  const receipt = `${site}/receipt/${i.paymentId}`;
  const what = i.upgrade ? `อัปเกรดเป็น${i.packageName}` : i.packageName;
  const period = i.periodStart && i.periodEnd ? `${thDate(i.periodStart)} – ${thDate(i.periodEnd)}` : null;
  const subject = `ชำระเงินสำเร็จ ${what}${i.receiptNo ? ` (ใบเสร็จ ${i.receiptNo})` : ""}`;
  const text = [
    `สวัสดีคุณ${who}`,
    "",
    `ได้รับชำระเงิน ${baht(i.amountSatang)} สำหรับ ${what} แล้ว ขอบคุณที่ไว้ใจฟิตเป้า`,
    "",
    ...(i.receiptNo ? [`เลขที่ใบเสร็จ: ${i.receiptNo}`] : []),
    `วันที่ชำระ: ${thDate(i.paidAt)}`,
    ...(period ? [`ใช้ได้: ${period}`] : []),
    "",
    `ดูและดาวน์โหลดใบเสร็จ: ${receipt}`,
    "",
    "ฟิตเป้า · ฟิตตรงเป้า ก้าวไปด้วยกัน",
    "อีเมลนี้ส่งอัตโนมัติหลังการชำระเงิน เก็บไว้เป็นหลักฐาน",
  ].join("\n");
  const html = layout({
    site,
    heading: "ชำระเงินสำเร็จ",
    rows: [
      p(`สวัสดีคุณ${esc(who)}`),
      p(`ได้รับชำระเงินสำหรับ <strong>${esc(what)}</strong> แล้ว ขอบคุณที่ไว้ใจฟิตเป้า`),
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2dcef;border-bottom:1px solid #e2dcef;margin:8px 0 4px">
${i.receiptNo ? line("เลขที่ใบเสร็จ", i.receiptNo) : ""}
${line("ยอดชำระ", baht(i.amountSatang))}
${line("วันที่ชำระ", thDate(i.paidAt))}
${period ? line("ใช้ได้", period) : ""}
</table>`,
    ],
    button: { href: receipt, label: "ดูใบเสร็จ" },
    footer: "อีเมลนี้ส่งอัตโนมัติหลังการชำระเงิน เก็บไว้เป็นหลักฐาน",
  });
  return { subject, html, text };
}

export function expiryReminderEmail({ name, siteUrl, packageName, periodEnd, daysLeft }: { name: string; siteUrl: string; packageName: string; periodEnd: string; daysLeft: number }) {
  const site = siteUrl.replace(/\/+$/, "");
  const who = name.trim() || "ลูกค้า";
  const renew = `${site}/client/billing`;
  const when = daysLeft <= 1 ? "พรุ่งนี้" : `ในอีก ${daysLeft} วัน`;
  const subject = daysLeft <= 1 ? `แพ็กเกจ${packageName}หมดพรุ่งนี้` : `แพ็กเกจ${packageName}เหลืออีก ${daysLeft} วัน`;
  const text = [
    `สวัสดีคุณ${who}`,
    "",
    `แพ็กเกจ ${packageName} จะหมด${when} (${thDate(periodEnd)})`,
    "ต่ออายุตอนนี้ แพ็กใหม่เริ่มต่อจากวันหมดอายุเดิม วันที่เหลือไม่หาย โค้ชดูแลต่อได้ไม่สะดุด",
    "",
    `ต่ออายุ: ${renew}`,
    "",
    "ไม่มีการตัดเงินอัตโนมัติ ถ้าไม่ต่อ แพ็กเกจจะหมดเองตามวันที่",
    "ฟิตเป้า · ฟิตตรงเป้า ก้าวไปด้วยกัน",
  ].join("\n");
  const html = layout({
    site,
    heading: subject,
    rows: [
      p(`สวัสดีคุณ${esc(who)}`),
      p(`แพ็กเกจ <strong>${esc(packageName)}</strong> จะหมด${esc(when)} (${esc(thDate(periodEnd))})`),
      p("ต่ออายุตอนนี้ แพ็กใหม่เริ่มต่อจากวันหมดอายุเดิม วันที่เหลือไม่หาย โค้ชดูแลต่อได้ไม่สะดุด"),
    ],
    button: { href: renew, label: "ต่ออายุแพ็กเกจ" },
    footer: "ไม่มีการตัดเงินอัตโนมัติ ถ้าไม่ต่อ แพ็กเกจจะหมดเองตามวันที่ อีเมลนี้ส่งเพราะคุณมีแพ็กเกจกับฟิตเป้า",
  });
  return { subject, html, text };
}

/** which reminder (7 days or 1 day before) is due for a package ending at periodEnd; null = none today */
export function reminderDue(periodEnd: string, now = Date.now()): { kind: "expiry7" | "expiry1"; daysLeft: number } | null {
  const left = Math.ceil((new Date(periodEnd).getTime() - now) / 86_400_000);
  if (left < 1) return null;
  if (left <= 1) return { kind: "expiry1", daysLeft: 1 };
  if (left <= 7) return { kind: "expiry7", daysLeft: left };
  return null;
}
