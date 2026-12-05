/**
 * Paying by bank transfer or QR (README 6.63): the account people pay to, the Thai QR with the amount filled in, and
 * the checks on a slip picture. Pure; tests in transfer.test.ts. The server parts are in lib/transfer-data.ts.
 */

export type TransferKind = "payment" | "gym_order" | "session_pack" | "ad" | "saas";
export const TRANSFER_KIND_LABEL: Record<TransferKind, string> = {
  payment: "แพ็กเทรนออนไลน์",
  gym_order: "บัตรยิม",
  session_pack: "แพ็กเทรนที่ยิม",
  ad: "โฆษณา",
  saas: "สมาชิกเทรนเนอร์",
};

export interface TransferAccount {
  bank: string;
  accountNo: string;
  accountName: string;
  /** the picture of the account's QR: a path in pay-info, or a file of the app (starts with /) */
  qrPath: string | null;
  /** what the account's QR says (Thai QR), used to make a QR with the amount; null = only the picture */
  qrPayload: string | null;
}

/** 10 digits (most Thai banks) as xxx-x-xxxxx-x; other lengths as they are */
export function formatAccountNo(no: string) {
  const d = no.replace(/\D/g, "");
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 4)}-${d.slice(4, 9)}-${d.slice(9)}` : d;
}

/** the admin's form → a clean account, or what is wrong */
export function cleanAccount(input: { bank: unknown; accountNo: unknown; accountName: unknown }): { ok: true; bank: string; accountNo: string; accountName: string } | { ok: false; error: string } {
  const bank = String(input.bank ?? "").replace(/\s+/g, " ").trim();
  const accountNo = String(input.accountNo ?? "").replace(/[\s-]/g, "");
  const accountName = String(input.accountName ?? "").replace(/\s+/g, " ").trim();
  if (bank.length < 2 || bank.length > 80) return { ok: false, error: "ใส่ชื่อธนาคาร" };
  if (!/^[0-9]{10,15}$/.test(accountNo)) return { ok: false, error: "เลขบัญชีต้องเป็นตัวเลข 10–15 หลัก" };
  if (accountName.length < 2 || accountName.length > 120) return { ok: false, error: "ใส่ชื่อบัญชี" };
  return { ok: true, bank, accountNo, accountName };
}

/** CRC-16/CCITT-FALSE, as the Thai QR standard (EMVCo) uses for its last field */
export function crc16(text: string) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** the fields of a QR payload (2-digit tag, 2-digit length, value), or null when it doesn't read */
export function tlv(payload: string): [string, string][] | null {
  const out: [string, string][] = [];
  let i = 0;
  while (i < payload.length) {
    const tag = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!/^\d\d$/.test(tag) || !/^\d\d$/.test(payload.slice(i + 2, i + 4)) || i + 4 + len > payload.length) return null;
    out.push([tag, payload.slice(i + 4, i + 4 + len)]);
    i += 4 + len;
  }
  return out;
}

/** a Thai QR for money in baht: starts right, ends with a correct checksum, says Thailand and baht, pays a PromptPay or bank account */
export function isThaiQr(payload: string | null | undefined): payload is string {
  if (!payload || payload.length > 512 || !payload.startsWith("000201")) return false;
  const fields = tlv(payload);
  if (!fields) return false;
  const tags = new Map(fields);
  const last = fields.at(-1);
  if (!last || last[0] !== "63" || last[1].length !== 4) return false;
  if (crc16(payload.slice(0, -4)) !== last[1].toUpperCase()) return false;
  return tags.get("58") === "TH" && tags.get("53") === "764" && (tags.has("29") || tags.has("30"));
}

/** the account's QR with this amount filled in (a one-time QR: the payer's bank app shows the amount, fixed) */
export function qrWithAmount(payload: string, amountSatang: number): string | null {
  if (!isThaiQr(payload) || !Number.isInteger(amountSatang) || amountSatang <= 0 || amountSatang > 99_999_999_99) return null;
  const amount = (amountSatang / 100).toFixed(2);
  const fields = tlv(payload)!.filter(([t]) => t !== "54" && t !== "63").map(([t, v]): [string, string] => (t === "01" ? ["01", "12"] : [t, v]));
  if (!fields.some(([t]) => t === "01")) fields.splice(1, 0, ["01", "12"]);
  const at = fields.findIndex(([t]) => Number(t) > 54);
  fields.splice(at < 0 ? fields.length : at, 0, ["54", amount]);
  const body = fields.map(([t, v]) => `${t}${String(v.length).padStart(2, "0")}${v}`).join("") + "6304";
  return body + crc16(body);
}

/** a picture's kind from its first bytes (not from its name): only these are taken as a slip */
export function imageKind(head: Uint8Array): "jpg" | "png" | "webp" | "heic" | null {
  const at = (i: number, ...b: number[]) => b.every((x, j) => head[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  const brand = String.fromCharCode(...head.slice(8, 12));
  if (at(4, 0x66, 0x74, 0x79, 0x70) && ["heic", "heix", "mif1", "msf1", "hevc"].includes(brand)) return "heic";
  return null;
}

export const SLIP_MAX_BYTES = 10 * 1024 * 1024;

/** a short code for a purchase that the payer and the admin can say to each other */
export const transferCode = (id: string) => `FP-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** the slip's path must be in the payer's own folder of pay-slips, made by our upload (no "..", a known picture kind) */
export const slipPathOk = (path: string, userId: string) =>
  path.length <= 300 && path.startsWith(`${userId}/`) && !path.includes("..") && /^[0-9a-f-]{36}\/[0-9]+-[0-9a-f]{8}\.(jpg|png|webp|heic)$/i.test(path);
