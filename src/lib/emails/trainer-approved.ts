// The email a trainer gets when an admin approves the account (pure: unit tested in hardening.test.ts)
// ฟิตเป้า CI: orange button with white label, navy text; the logo is a PNG because most mail apps block SVG.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function trainerApprovedEmail({ name, inviteCode, siteUrl }: { name: string; inviteCode: string | null; siteUrl: string }) {
  const site = siteUrl.replace(/\/+$/, "");
  const login = `${site}/login`;
  const invite = inviteCode ? `${site}/register?code=${encodeURIComponent(inviteCode)}` : null;
  const who = name.trim() || "โค้ช";
  const subject = "บัญชีเทรนเนอร์ฟิตเป้าของคุณได้รับอนุมัติแล้ว";

  const steps = [
    `เข้าสู่ระบบที่ ${login}`,
    invite ? `ส่งลิงก์สมัครนี้ให้ลูกค้า ${invite} (หรือให้ลูกค้ากรอกรหัสเชิญ ${inviteCode})` : "รับรหัสเชิญลูกค้าได้ที่หน้าบัญชีหลังเข้าสู่ระบบ",
    "เพิ่มบัญชีรับเงินที่หน้า รายได้ เพื่อถอนค่าเทรนที่ลูกค้าจ่ายผ่านแอป",
  ];
  const text = [
    `สวัสดีคุณ${who}`,
    "",
    "บัญชีเทรนเนอร์ของคุณผ่านการตรวจแล้ว เริ่มรับลูกค้าได้ทันที",
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "ดูค่าธรรมเนียมและวิธีขึ้นระดับโค้ชได้ที่หน้า ระดับโค้ช",
    "",
    "ฟิตเป้า · ฟิตตรงเป้า ก้าวไปด้วยกัน",
    "อีเมลนี้ส่งอัตโนมัติจากฟิตเป้า เพราะคุณสมัครเป็นเทรนเนอร์",
  ].join("\n");

  const li = (html: string) => `<li style="margin:0 0 8px">${html}</li>`;
  const a = (href: string, label = href) => `<a href="${esc(href)}" style="color:#5030b5">${esc(label)}</a>`;
  const html = `<!doctype html><html lang="th"><body style="margin:0;background:#f8f7fc;font-family:Arial,'Noto Sans Thai',sans-serif;color:#321574">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2dcef;border-top:4px solid #7047eb;border-radius:16px">
<tr><td style="padding:24px 24px 8px"><img src="${esc(`${site}/brand/logo-email.png`)}" width="180" height="59" alt="ฟิตเป้า (fitpao)" style="display:block;border:0;font-size:20px;font-weight:700;color:#321574"></td></tr>
<tr><td style="padding:8px 24px;font-size:16px;line-height:1.6">
<p style="margin:0 0 12px">สวัสดีคุณ${esc(who)}</p>
<p style="margin:0 0 16px">บัญชีเทรนเนอร์ของคุณ<strong>ผ่านการตรวจแล้ว</strong> เริ่มรับลูกค้าได้ทันที</p>
<p style="margin:0 0 20px"><a href="${esc(login)}" style="display:inline-block;background:#7047eb;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:700">เข้าสู่ระบบ</a></p>
<ol style="margin:0 0 16px;padding-left:20px">
${li(`เข้าสู่ระบบที่ ${a(login)}`)}
${li(invite ? `ส่งลิงก์สมัครนี้ให้ลูกค้า ${a(invite)} หรือให้ลูกค้ากรอกรหัสเชิญ <strong style="letter-spacing:2px">${esc(inviteCode!)}</strong>` : "รับรหัสเชิญลูกค้าได้ที่หน้าบัญชีหลังเข้าสู่ระบบ")}
${li("เพิ่มบัญชีรับเงินที่หน้า <strong>รายได้</strong> เพื่อถอนค่าเทรนที่ลูกค้าจ่ายผ่านแอป")}
</ol>
<p style="margin:0 0 16px;color:#625d78;font-size:14px">ดูค่าธรรมเนียมและวิธีขึ้นระดับโค้ชได้ที่หน้า ระดับโค้ช</p>
</td></tr>
<tr><td style="padding:16px 24px 24px;border-top:1px solid #e2dcef;color:#625d78;font-size:12px"><strong style="color:#321574">ฟิตเป้า</strong> · ฟิตตรงเป้า ก้าวไปด้วยกัน<br>อีเมลนี้ส่งอัตโนมัติจากฟิตเป้า เพราะคุณสมัครเป็นเทรนเนอร์</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}
