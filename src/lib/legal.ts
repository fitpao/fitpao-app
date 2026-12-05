/**
 * The six legal documents, their versions and who accepts them when (safe to import in the browser).
 *
 * Changing the wording of a document: raise its version and its effective date here. Terms, privacy notice and
 * trainer agreement versions are compared with profiles.legal_accepted, so everyone is asked to accept the new
 * version on their next visit (/legal/accept). Health consent, health disclaimer and refund policy are recorded
 * again the next time the client submits the intake or pays.
 *
 * DRAFTS: the wording in components/legal/ was written as a starting point and must be checked by a Thai lawyer
 * (and the tax parts by an accountant) before real customers pay.
 */
export type LegalKind = "terms" | "privacy" | "health" | "refund" | "disclaimer" | "trainer";

export interface LegalDoc {
  kind: LegalKind;
  title: string;
  /** one line for lists */
  summary: string;
  version: string;
  /** ISO date the version takes effect */
  effective: string;
  audience: string;
  /** where the app asks for it */
  when: string;
}

export const LEGAL: Record<LegalKind, LegalDoc> = {
  terms: {
    kind: "terms", title: "ข้อกำหนดการใช้งาน", version: "1.0", effective: "2026-11-10", audience: "ผู้ใช้ทุกคน", when: "ตอนสมัคร",
    summary: "บริการคืออะไร ข้อห้าม การระงับบัญชี และการระงับข้อพิพาท",
  },
  privacy: {
    kind: "privacy", title: "ประกาศความเป็นส่วนตัว", version: "1.1", effective: "2026-11-29", audience: "ผู้ใช้ทุกคน", when: "ตอนสมัคร ก่อนเก็บข้อมูล",
    summary: "เก็บข้อมูลอะไร ใช้ทำอะไร ส่งให้ใคร เก็บนานเท่าไร และสิทธิของคุณตาม PDPA",
  },
  health: {
    kind: "health", title: "ความยินยอมข้อมูลสุขภาพ", version: "1.0", effective: "2026-11-10", audience: "ลูกค้า", when: "ตอนสมัคร (ไม่บังคับ) และตอนกรอกแบบประเมินสุขภาพ",
    summary: "เก็บข้อมูลสุขภาพอะไร ใครเห็น (โค้ชของคุณ) และถอนความยินยอมอย่างไร",
  },
  refund: {
    kind: "refund", title: "นโยบายยกเลิกและคืนเงิน", version: "1.1", effective: "2026-11-29", audience: "ลูกค้า", when: "ตอนสมัคร และหน้าแพ็กเกจก่อนชำระเงิน",
    summary: "คืนเงินได้ภายในกี่วัน กรณีเปลี่ยนโค้ช และกรณีโค้ชถูกระงับ",
  },
  disclaimer: {
    kind: "disclaimer", title: "คำเตือนด้านสุขภาพ", version: "1.0", effective: "2026-11-10", audience: "ลูกค้า", when: "ตอนสมัคร และในแบบประเมินสุขภาพ",
    summary: "บริการนี้ไม่ใช่คำแนะนำทางการแพทย์ ผลตรวจผิดปกติต้องพบแพทย์",
  },
  trainer: {
    kind: "trainer", title: "สัญญาเทรนเนอร์", version: "1.0", effective: "2026-11-10", audience: "เทรนเนอร์", when: "ตอนสมัครเป็นเทรนเนอร์ (มีผลเมื่ออนุมัติ)",
    summary: "ส่วนแบ่งรายได้ รอบจ่าย ภาษี การรักษาความลับลูกค้า ข้อห้ามเรื่องยา และมาตรฐานการตอบลูกค้า",
  },
};

export const LEGAL_ORDER: LegalKind[] = ["terms", "privacy", "health", "disclaimer", "refund", "trainer"];

export const legalHref = (k: LegalKind) => `/legal/${k}`;

/** 'terms@1.0' — the form recorded in the consents table */
export const consentItem = (k: LegalKind) => `${k}@${LEGAL[k].version}`;

/** what an account must have accepted to use the app (in this order; compared with profiles.legal_accepted) */
export const requiredLegal = (role: string): LegalKind[] => (role === "trainer" ? ["terms", "privacy", "trainer"] : ["terms", "privacy"]);
export const legalBundle = (role: string) => requiredLegal(role).map(consentItem).join(",");

/** true when the account still has to accept the current terms / privacy notice (/ trainer agreement) */
export const needsLegal = (p: { role: string; legal_accepted?: string | null }) => p.role !== "admin" && p.legal_accepted !== legalBundle(p.role);

export interface SignupDoc {
  kind: LegalKind;
  /** the checkbox text */
  label: string;
  required: boolean;
  /** shown under an optional box */
  note?: string;
}

/**
 * Every document for the role, shown in full on the sign-up form, each with its own box.
 * The health consent stays optional there (PDPA: freely given, never bundled) and is asked again at the intake.
 */
export function signupDocs(role: string): SignupDoc[] {
  const base: SignupDoc[] = [
    { kind: "terms", required: true, label: "ฉันอายุ 20 ปีขึ้นไป (หรือผู้ปกครองยินยอมให้สมัครแล้ว) อ่านและยอมรับข้อกำหนดการใช้งาน" },
    { kind: "privacy", required: true, label: "ฉันอ่านและรับทราบประกาศความเป็นส่วนตัว" },
  ];
  if (role === "trainer") return [...base, { kind: "trainer", required: true, label: "ฉันอ่านและยอมรับสัญญาเทรนเนอร์ (มีผลเมื่อผู้ดูแลอนุมัติบัญชี)" }];
  return [
    ...base,
    { kind: "disclaimer", required: true, label: "ฉันรับทราบว่าบริการนี้ไม่ใช่คำแนะนำทางการแพทย์ และผลตรวจผิดปกติต้องพบแพทย์" },
    { kind: "refund", required: true, label: "ฉันอ่านและรับทราบนโยบายยกเลิกและคืนเงิน" },
    {
      kind: "health", required: false,
      label: "ฉันยินยอมให้เก็บข้อมูลสุขภาพ และให้โค้ชที่ดูแลฉันใช้เพื่อวางแผนการฝึกและอาหาร",
      note: "ไม่บังคับตอนสมัคร จะถามอีกครั้งตอนกรอกแบบประเมินสุขภาพ และถอนได้ทุกเมื่อที่หน้าบัญชี",
    },
  ];
}

/** checkbox name on the sign-up form */
export const signupField = (k: LegalKind) => `doc_${k}`;

/** the documents accepted together with the health intake */
export const intakeConsents = () => [consentItem("health"), consentItem("disclaimer")].join(",");
