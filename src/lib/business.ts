import "server-only";

/**
 * Who runs the service — shown on the legal pages and receipts. Set in Vercel → Settings → Environment Variables.
 * Not set → a visible [placeholder], so a missing value is noticed before launch.
 */
export interface Business {
  name: string;
  taxId: string | null;
  address: string;
  phone: string | null;
  email: string;
  dpoName: string;
  dpoEmail: string;
  vatRegistered: boolean;
  configured: boolean;
}

const v = (x: string | undefined) => (x && x.trim() ? x.trim() : null);

export function business(): Business {
  const name = v(process.env.BUSINESS_NAME);
  const email = v(process.env.CONTACT_EMAIL);
  const address = v(process.env.BUSINESS_ADDRESS);
  return {
    name: name ?? "[ชื่อผู้ให้บริการ: ตั้ง BUSINESS_NAME]",
    taxId: v(process.env.BUSINESS_TAX_ID),
    address: address ?? "[ที่อยู่: ตั้ง BUSINESS_ADDRESS]",
    phone: v(process.env.BUSINESS_PHONE),
    email: email ?? "[อีเมลติดต่อ: ตั้ง CONTACT_EMAIL]",
    dpoName: v(process.env.DPO_NAME) ?? "เจ้าหน้าที่คุ้มครองข้อมูลส่วนบุคคล",
    dpoEmail: v(process.env.DPO_EMAIL) ?? email ?? "[อีเมล DPO: ตั้ง DPO_EMAIL]",
    vatRegistered: process.env.VAT_REGISTERED === "true",
    configured: !!(name && email && address),
  };
}

/** VAT included in a price (7/107), in satang */
export const vatIncluded = (satang: number) => Math.round((satang * 7) / 107);
