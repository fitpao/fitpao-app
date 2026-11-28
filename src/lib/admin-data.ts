/**
 * แก้ข้อมูล (README 6.43): what the admin may open and change by hand, with Thai labels, and how a form becomes a
 * patch. The database decides for real (admin_edit_level / admin_edit in 20261208020000_admin_data.sql): a column
 * missing here can't be edited, a column missing there is refused even if listed here. `two` marks the ones a
 * second admin approves (money, a role, a payment or pack state, the login e-mail) — shown before the admin saves.
 */

export type FieldType = "text" | "long" | "int" | "dec" | "money" | "date" | "datetime" | "bool" | "select" | "list";
export interface FieldDef {
  k: string;
  label: string;
  type: FieldType;
  options?: [string, string][];
  /** a second admin approves first */
  two?: boolean;
  /** may be left empty (null) */
  nullable?: boolean;
  /** written to another "table" than the row's own (the login e-mail lives in Auth: auth_email) */
  table?: "auth_email";
}
export interface TableDef {
  key: string;
  label: string;
  /** the column that names the person the row belongs to (search by name); null: search the row's own `name` */
  person: string | null;
  /** the row's key column */
  id: string;
  /** columns to read for the list (the fields are read too) */
  extra: string[];
  sub: (r: Row) => string;
  fields: FieldDef[];
}
export type Row = Record<string, unknown>;

const STATUS_TH: Record<string, string> = {
  active: "ใช้งาน", pending: "รอ", canceled: "ยกเลิก", past_due: "ค้างชำระ", expired: "หมดอายุ",
  succeeded: "สำเร็จ", failed: "ล้มเหลว", refunded: "คืนเงินแล้ว", processing: "กำลังโอน", paid: "จ่ายแล้ว",
  booked: "จองแล้ว", done: "เทรนแล้ว", late_cancel: "ยกเลิกกระชั้น", no_show_client: "ลูกค้าไม่มา", no_show_trainer: "เทรนเนอร์ไม่มา",
  hidden: "ซ่อน",
};
export const ROLE_TH: Record<string, string> = { client: "ลูกค้า", trainer: "เทรนเนอร์", admin: "แอดมิน" };
const st = (...xs: string[]): [string, string][] => xs.map((x) => [x, STATUS_TH[x] ?? x]);
const baht = (v: unknown) => (v == null ? "—" : `฿${(Number(v) / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 })}`);
const day = (v: unknown) => (v ? String(v).slice(0, 10) : "—");
const s = (v: unknown) => (v == null ? "" : String(v));

export const TABLES: TableDef[] = [
  {
    key: "profiles", label: "ผู้ใช้", person: "id", id: "id", extra: ["created_at"],
    sub: (r) => `${ROLE_TH[s(r.role)] ?? s(r.role)}${r.phone ? ` · ${r.phone}` : ""}`,
    fields: [
      { k: "full_name", label: "ชื่อ", type: "text" },
      { k: "phone", label: "เบอร์โทร", type: "text", nullable: true },
      { k: "email", label: "อีเมลเข้าระบบ", type: "text", two: true, table: "auth_email" },
      { k: "role", label: "บทบาท", type: "select", options: [["client", "ลูกค้า"], ["trainer", "เทรนเนอร์"], ["admin", "แอดมิน"]], two: true },
    ],
  },
  {
    key: "coach_profiles", label: "หน้าโค้ชออนไลน์", person: "trainer_id", id: "trainer_id", extra: [],
    sub: (r) => s(r.headline),
    fields: [
      { k: "headline", label: "คำโปรย", type: "text", nullable: true },
      { k: "about", label: "แนะนำตัว", type: "long", nullable: true },
      { k: "experience_years", label: "ประสบการณ์ (ปี)", type: "int", nullable: true },
      { k: "specialties", label: "ความเชี่ยวชาญ", type: "list" },
      { k: "social_url", label: "ลิงก์", type: "text", nullable: true },
    ],
  },
  {
    key: "onsite_profiles", label: "เทรนเนอร์ที่ยิม", person: "trainer_id", id: "trainer_id", extra: [],
    sub: (r) => s(r.headline),
    fields: [
      { k: "headline", label: "คำโปรย", type: "text", nullable: true },
      { k: "about", label: "แนะนำตัว", type: "long", nullable: true },
      { k: "specialties", label: "ความเชี่ยวชาญ", type: "list" },
      { k: "listed", label: "แสดงในหน้าค้นหา", type: "bool" },
      { k: "mobile_area", label: "พื้นที่รับเทรนนอกยิม", type: "text", nullable: true },
      { k: "mobile_radius_km", label: "รัศมีนอกยิม (กม.)", type: "int", nullable: true },
      { k: "mobile_fee_satang", label: "ค่าเดินทางนอกยิม", type: "money", nullable: true, two: true },
      { k: "own_rate", label: "ราคาต่อครั้ง (ที่ตั้งเอง)", type: "money", nullable: true, two: true },
      { k: "own_trial", label: "ราคาทดลอง (ที่ตั้งเอง)", type: "money", nullable: true, two: true },
      { k: "own_monthly", label: "ราคารายเดือน (ที่ตั้งเอง)", type: "money", nullable: true, two: true },
      { k: "admin_rate", label: "ราคาพิเศษต่อครั้ง (ทีมตั้ง)", type: "money", nullable: true, two: true },
      { k: "admin_trial", label: "ราคาทดลองพิเศษ (ทีมตั้ง)", type: "money", nullable: true, two: true },
      { k: "admin_monthly", label: "ราคารายเดือนพิเศษ (ทีมตั้ง)", type: "money", nullable: true, two: true },
    ],
  },
  {
    key: "gyms", label: "ยิม", person: null, id: "id", extra: [],
    sub: (r) => `${r.area ? `ย่าน${r.area}` : "ไม่ระบุย่าน"}${r.status === "hidden" ? " · ซ่อน" : ""}`,
    fields: [
      { k: "name", label: "ชื่อยิม", type: "text" },
      { k: "area", label: "ย่าน", type: "text", nullable: true },
      { k: "address", label: "ที่อยู่", type: "long", nullable: true },
      { k: "maps_url", label: "ลิงก์แผนที่", type: "text", nullable: true },
      { k: "open_hours", label: "เวลาเปิด", type: "text", nullable: true },
      { k: "amenities", label: "สิ่งอำนวยความสะดวก", type: "list" },
      { k: "about", label: "แนะนำยิม", type: "long", nullable: true },
      { k: "status", label: "การแสดง", type: "select", options: st("active", "hidden") },
      { k: "paused", label: "พักการขายชั่วคราว", type: "bool" },
      { k: "trainer_policy", label: "เทรนเนอร์นอก", type: "select", options: [["member", "ต้องเป็นสมาชิก"], ["pass", "ซื้อบัตรเข้า"], ["closed", "ไม่รับ"]] },
      { k: "partner", label: "ขายในแอป (พาร์ทเนอร์)", type: "bool", two: true },
      { k: "counter_price_satang", label: "ค่าเข้าหน้าเคาน์เตอร์", type: "money", two: true },
    ],
  },
  {
    key: "subscriptions", label: "แพ็กเกจออนไลน์ที่ซื้อ", person: "client_id", id: "id", extra: ["created_at"],
    sub: (r) => `${STATUS_TH[s(r.status)] ?? s(r.status)} · ${day(r.current_period_start)} ถึง ${day(r.current_period_end)}`,
    fields: [
      { k: "status", label: "สถานะ", type: "select", options: st("pending", "active", "past_due", "canceled", "expired"), two: true },
      { k: "current_period_start", label: "เริ่ม", type: "datetime", nullable: true, two: true },
      { k: "current_period_end", label: "หมดอายุ", type: "datetime", nullable: true, two: true },
    ],
  },
  {
    key: "session_packs", label: "แพ็กเทรนที่ยิม", person: "client_id", id: "id", extra: ["created_at"],
    sub: (r) => `${r.sessions} ครั้ง · ${STATUS_TH[s(r.status)] ?? s(r.status)} · หมด ${day(r.expires_on)} · ${baht(r.total_satang)}`,
    fields: [
      { k: "expires_on", label: "วันหมดอายุ", type: "date", nullable: true },
      { k: "sessions", label: "จำนวนครั้ง", type: "int", two: true },
      { k: "refunded_sessions", label: "ครั้งที่คืนเงินแล้ว", type: "int", two: true },
      { k: "status", label: "สถานะ", type: "select", options: st("pending", "paid", "failed", "canceled"), two: true },
      { k: "price_satang", label: "ราคาแพ็ก", type: "money", two: true },
      { k: "total_satang", label: "ยอดที่ลูกค้าจ่าย", type: "money", two: true },
    ],
  },
  {
    key: "onsite_sessions", label: "นัดเทรนที่ยิม", person: "client_id", id: "id", extra: [],
    sub: (r) => `${s(r.starts_at).slice(0, 16).replace("T", " ")} · ${STATUS_TH[s(r.status)] ?? s(r.status)}`,
    fields: [
      { k: "starts_at", label: "เวลานัด", type: "datetime" },
      { k: "trainer_note", label: "บันทึกเทรนเนอร์", type: "long", nullable: true },
      { k: "status", label: "สถานะ", type: "select", options: st("booked", "done", "canceled", "late_cancel", "no_show_client", "no_show_trainer"), two: true },
    ],
  },
  {
    key: "client_intakes", label: "แบบประเมิน", person: "client_id", id: "client_id", extra: [],
    sub: (r) => [r.age && `${r.age} ปี`, r.weight_kg && `${r.weight_kg} กก.`].filter(Boolean).join(" · "),
    fields: [
      { k: "age", label: "อายุ", type: "int", nullable: true },
      { k: "height_cm", label: "ส่วนสูง (ซม.)", type: "dec", nullable: true },
      { k: "weight_kg", label: "น้ำหนัก (กก.)", type: "dec", nullable: true },
      { k: "body_fat_pct", label: "ไขมัน (%)", type: "dec", nullable: true },
      { k: "days_per_week", label: "ฝึกต่อสัปดาห์ (วัน)", type: "int", nullable: true },
      { k: "meals_per_day", label: "มื้อต่อวัน", type: "select", options: [["3", "3"], ["4", "4"], ["5", "5"]], nullable: true },
      { k: "conditions", label: "โรคประจำตัว", type: "long", nullable: true },
      { k: "medications", label: "ยาที่ใช้", type: "long", nullable: true },
      { k: "surgeries", label: "ประวัติผ่าตัด", type: "long", nullable: true },
      { k: "allergy_other", label: "แพ้อาหารอื่นๆ", type: "text", nullable: true },
      { k: "dislikes", label: "อาหารที่ไม่ทาน", type: "text", nullable: true },
      { k: "emergency_name", label: "ผู้ติดต่อฉุกเฉิน", type: "text", nullable: true },
      { k: "emergency_phone", label: "เบอร์ฉุกเฉิน", type: "text", nullable: true },
    ],
  },
  {
    key: "meal_plans", label: "แผนอาหาร", person: "client_id", id: "id", extra: [],
    sub: (r) => `${s(r.title)} · ${day(r.start_date)} ถึง ${day(r.end_date)}`,
    fields: [
      { k: "title", label: "ชื่อแผน", type: "text" },
      { k: "start_date", label: "เริ่ม", type: "date" },
      { k: "end_date", label: "ถึง", type: "date" },
      { k: "target_calories", label: "พลังงาน (kcal)", type: "int", nullable: true },
      { k: "target_protein_g", label: "โปรตีน (ก.)", type: "int", nullable: true },
      { k: "target_carbs_g", label: "คาร์บ (ก.)", type: "int", nullable: true },
      { k: "target_fat_g", label: "ไขมัน (ก.)", type: "int", nullable: true },
      { k: "notes", label: "หมายเหตุ", type: "long", nullable: true },
    ],
  },
  {
    key: "meals", label: "มื้ออาหาร", person: "client_id", id: "id", extra: [],
    sub: (r) => `${day(r.scheduled_date)} · ${s(r.name)}`,
    fields: [
      { k: "name", label: "ชื่อมื้อ", type: "text" },
      { k: "description", label: "รายละเอียด", type: "long", nullable: true },
      { k: "scheduled_date", label: "วันที่", type: "date" },
      { k: "calories", label: "พลังงาน (kcal)", type: "int", nullable: true },
      { k: "protein_g", label: "โปรตีน (ก.)", type: "dec", nullable: true },
      { k: "carbs_g", label: "คาร์บ (ก.)", type: "dec", nullable: true },
      { k: "fat_g", label: "ไขมัน (ก.)", type: "dec", nullable: true },
    ],
  },
  {
    key: "workouts", label: "ตารางฝึก", person: "client_id", id: "id", extra: [],
    sub: (r) => `${day(r.scheduled_date)} · ${r.is_rest_day ? "วันพัก" : s(r.title)}`,
    fields: [
      { k: "scheduled_date", label: "วันที่", type: "date" },
      { k: "title", label: "ชื่อ", type: "text" },
      { k: "notes", label: "หมายเหตุ", type: "long", nullable: true },
      { k: "is_rest_day", label: "วันพัก", type: "bool" },
    ],
  },
  {
    key: "body_logs", label: "บันทึกร่างกาย", person: "client_id", id: "id", extra: [],
    sub: (r) => `${day(r.log_date)} · ${r.weight_kg} กก.`,
    fields: [
      { k: "log_date", label: "วันที่", type: "date" },
      { k: "weight_kg", label: "น้ำหนัก (กก.)", type: "dec" },
      { k: "body_fat_pct", label: "ไขมัน (%)", type: "dec", nullable: true },
      { k: "muscle_kg", label: "กล้ามเนื้อ (กก.)", type: "dec", nullable: true },
      { k: "waist_cm", label: "รอบเอว (ซม.)", type: "dec", nullable: true },
      { k: "hip_cm", label: "รอบสะโพก (ซม.)", type: "dec", nullable: true },
      { k: "note", label: "บันทึก", type: "long", nullable: true },
    ],
  },
  {
    key: "supplements", label: "อาหารเสริม", person: "client_id", id: "id", extra: [],
    sub: (r) => `${s(r.name)} · ${s(r.dose)}${r.active ? "" : " · หยุดแล้ว"}`,
    fields: [
      { k: "name", label: "ชื่อ", type: "text" },
      { k: "dose", label: "ปริมาณ", type: "text" },
      { k: "note", label: "หมายเหตุ", type: "long", nullable: true },
      { k: "active", label: "ยังใช้อยู่", type: "bool" },
    ],
  },
  {
    key: "payments", label: "การชำระเงิน", person: "client_id", id: "id", extra: ["created_at"],
    sub: (r) => `${baht(r.amount_satang)} · ${STATUS_TH[s(r.status)] ?? s(r.status)} · ${day(r.created_at)}`,
    fields: [
      { k: "amount_satang", label: "ยอด", type: "money", two: true },
      { k: "status", label: "สถานะ", type: "select", options: st("pending", "succeeded", "failed", "refunded"), two: true },
      { k: "receipt_name", label: "ชื่อในใบเสร็จ", type: "text", nullable: true, two: true },
    ],
  },
  {
    key: "payouts", label: "การถอนเงิน", person: "trainer_id", id: "id", extra: ["requested_at"],
    sub: (r) => `${baht(r.amount_satang)} · ${STATUS_TH[s(r.status)] ?? s(r.status)} · ${day(r.requested_at)}`,
    fields: [
      { k: "status", label: "สถานะ", type: "select", options: st("processing", "paid", "failed"), two: true },
      { k: "provider_ref", label: "เลขอ้างอิงการโอน", type: "text", nullable: true, two: true },
      { k: "failure_reason", label: "เหตุผลที่ไม่สำเร็จ", type: "text", nullable: true },
    ],
  },
];

export const tableOf = (key: string | null | undefined) => TABLES.find((t) => t.key === key) ?? null;
export const fieldOf = (table: string, col: string) => {
  // the login e-mail is listed under the user
  if (table === "auth_email" && col === "email") return TABLES[0].fields.find((f) => f.k === "email")!;
  return tableOf(table)?.fields.find((f) => f.k === col) ?? null;
};
export const tableLabel = (key: string) => (key === "auth_email" ? "อีเมลเข้าระบบ" : tableOf(key)?.label ?? key);
/** columns to read from the table itself (the e-mail comes from Auth) */
export const readCols = (t: TableDef) => [...new Set([t.id, ...(t.person && t.person !== t.id ? [t.person] : []), ...t.extra, ...t.fields.filter((f) => !f.table).map((f) => f.k), ...(t.key === "gyms" ? ["name"] : [])])];

/** a value as the admin reads it */
export function show(f: FieldDef | null, v: unknown): string {
  if (v == null || v === "") return "—";
  if (!f) return typeof v === "object" ? JSON.stringify(v) : String(v);
  switch (f.type) {
    case "money": return baht(v);
    case "bool": return v ? "ใช่" : "ไม่ใช่";
    case "list": return Array.isArray(v) ? (v.length ? v.join(", ") : "—") : String(v);
    case "select": return f.options?.find(([k]) => k === String(v))?.[1] ?? String(v);
    case "datetime": return new Date(String(v)).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
    case "date": return day(v);
    default: return String(v);
  }
}

/** the value put in the form (money in baht, a time in Bangkok's datetime-local) */
export function inputValue(f: FieldDef, v: unknown): string {
  if (v == null) return "";
  switch (f.type) {
    case "money": return String(Number(v) / 100);
    case "list": return Array.isArray(v) ? v.join(", ") : String(v);
    case "bool": return v ? "true" : "false";
    case "date": return day(v);
    case "datetime": {
      const d = new Date(String(v));
      if (Number.isNaN(d.getTime())) return "";
      return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16); // Bangkok, no daylight saving
    }
    default: return String(v);
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The form's values → the changed fields only, typed as the database wants them, split by where they are written
 * (the row's own table, or auth_email). An empty field clears a nullable column; a wrong value is an error.
 */
export function parsePatch(t: TableDef, form: (k: string) => string | null, row: Row): { patches: Record<string, Row>; error?: string } {
  const patches: Record<string, Row> = {};
  for (const f of t.fields) {
    const raw = form(`f_${f.k}`);
    if (raw == null) continue; // not on the form
    const txt = raw.trim();
    let v: unknown;
    if (txt === "" && f.type !== "bool" && f.type !== "list") {
      if (!f.nullable) return { patches, error: `${f.label}: ต้องกรอก` };
      v = null;
    } else {
      switch (f.type) {
        case "int": {
          if (!/^-?\d+$/.test(txt)) return { patches, error: `${f.label}: ต้องเป็นจำนวนเต็ม` };
          v = Number(txt);
          break;
        }
        case "dec": {
          if (!/^-?\d+(\.\d+)?$/.test(txt)) return { patches, error: `${f.label}: ต้องเป็นตัวเลข` };
          v = Number(txt);
          break;
        }
        case "money": {
          if (!/^\d+(\.\d{1,2})?$/.test(txt.replace(/,/g, ""))) return { patches, error: `${f.label}: ใส่เป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง` };
          v = Math.round(Number(txt.replace(/,/g, "")) * 100);
          break;
        }
        case "bool": v = txt === "true"; break;
        case "list": v = txt.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 20); break;
        case "select": {
          if (!f.options?.some(([k]) => k === txt)) return { patches, error: `${f.label}: ค่าไม่ถูกต้อง` };
          v = f.k === "meals_per_day" ? Number(txt) : txt;
          break;
        }
        case "date": {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(txt)) return { patches, error: `${f.label}: วันที่ไม่ถูกต้อง` };
          v = txt;
          break;
        }
        case "datetime": {
          if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(txt)) return { patches, error: `${f.label}: เวลาไม่ถูกต้อง` };
          v = new Date(`${txt}:00+07:00`).toISOString();
          break;
        }
        case "text": {
          if (f.k === "email") {
            v = txt.toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))) return { patches, error: "อีเมลไม่ถูกต้อง" };
          } else v = txt;
          break;
        }
        default: v = txt;
      }
    }
    const before = row[f.k];
    const changed = f.type === "datetime" || f.type === "date"
      ? (before == null ? v != null : v == null || new Date(String(before)).getTime() !== new Date(String(v)).getTime())
      : f.type === "dec" ? (before == null ? v != null : v == null || Number(before) !== v)
      : !same(before, v);
    if (!changed) continue;
    const target = f.table ?? t.key;
    (patches[target] ??= {})[f.k] = v;
  }
  return { patches };
}

/** a reason the team can read later: 10 to 300 characters, like the database asks */
export const reasonIssue = (r: string) => (r.trim().length < 10 ? "ใส่เหตุผลอย่างน้อย 10 ตัวอักษร (เช่น เลขเคส หรือสิ่งที่ลูกค้าแจ้ง)" : r.trim().length > 300 ? "เหตุผลยาวเกิน 300 ตัวอักษร" : null);

export const EDIT_STATUS: Record<string, string> = { applied: "มีผลแล้ว", pending: "รอแอดมินคนที่สอง", rejected: "ไม่อนุมัติ", withdrawn: "ถอนคำขอ", stale: "ไม่ได้ใช้ (ข้อมูลเปลี่ยนก่อนอนุมัติ)", reverted: "ย้อนแล้ว" };
export const SELF_FIELD: Record<string, string> = { cover_path: "รูปปก", logo_path: "โลโก้", headline: "คำโปรย", about: "แนะนำตัว", experience_years: "ประสบการณ์", specialties: "ความเชี่ยวชาญ", open_hours: "เวลาเปิด", amenities: "สิ่งอำนวยความสะดวก" };
