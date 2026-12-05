/**
 * Feature switches: what each one is, and the rules that follow from it (safe to import in the browser).
 *
 * The live values are in the database table feature_switches. Only an admin changes them, at
 * หลังบ้าน → สวิตช์ฟีเจอร์ (/admin/settings); it takes effect on the next page load for everyone, no redeploy.
 * Server code reads them with getSwitches() / athleteEnabled() from "@/lib/switches".
 *
 * หมวดนักกีฬา (แพ็กนักกีฬา อัปเกรด ผลเลือด ความดัน ยาตามใบสั่งแพทย์ แจ้งเตือนผลตรวจ):
 * ปิดแล้วโค้ดและข้อมูลในฐานข้อมูลยังอยู่ครบ แค่ซ่อนหน้า เมนู แพ็กเกจ และไม่รับการซื้อหรือบันทึกใหม่
 * (ฐานข้อมูลปฏิเสธการบันทึกผลเลือด ความดัน และยาใหม่เองด้วย ผ่าน my_athlete_access())
 *
 * ทัวร์ลูกค้า / ทัวร์โค้ช (client_tour, coach_tour): ไกด์เริ่มต้นใช้งาน 6 ภารกิจบนบัญชีจริง (src/lib/guide.ts)
 * เริ่มต้นปิดไว้ (เฟสถัดไป) ความคืบหน้าอ่านจากข้อมูลจริงเสมอ เปิดเมื่อไรก็นับต่อจากที่ทำไปแล้ว
 *
 * เฟส 2–3 (onsite find gyms quests ads): ย้ายจากเดโมเข้าแอปจริงทีละขั้น (PORTING.md) สวิตช์ที่ขั้นยังไม่เสร็จล็อกไว้
 * (SWITCH_INFO.locked): หน้าแอดมินกดเปิดไม่ได้ และ getSwitches() ถือว่าปิดเสมอ ยิมพาร์ทเนอร์ (gyms) เปิดได้แล้วตั้งแต่ขั้น 2
 * ภารกิจ (quests) เปิดได้ตั้งแต่ขั้น 5 และดีล/โฆษณา (ads) ตั้งแต่ขั้น 6 ตอนนี้ไม่มีสวิตช์ที่ล็อกแล้ว
 *
 * Adding a switch later: add the key here and in the check constraint of feature_switches with a migration
 * that inserts its row (see 20261115000000_guides.sql).
 */
export interface Switches {
  athlete: boolean;
  client_tour: boolean;
  coach_tour: boolean;
  /** เทรนเนอร์ที่ยิม: นัด เช็คอิน QR แพ็กเซสชัน (needs nothing else) */
  onsite: boolean;
  /** ลูกค้าหาเทรนเนอร์ใกล้ตัวแบบ Grab (needs onsite) */
  find: boolean;
  /** ยิมพาร์ทเนอร์: หน้ายิม บัตรเข้ายิม สมาชิก บัตรเทรนเนอร์ PT ของยิม (stands alone) */
  gyms: boolean;
  /** เช็คอินยิมและภารกิจ: QR หน้าเคาน์เตอร์ ตำแหน่งมือถือ XP เลเวล รางวัลจากยิม (needs onsite) */
  quests: boolean;
  /** ดีล แคมเปญ โค้ดพาร์ทเนอร์ ภารกิจสปอนเซอร์ และโฆษณา (needs onsite) */
  ads: boolean;
  /** เฟส 4 Wellness (README 6.46): one switch for each kind of provider (stand alone) */
  wellness_physio: boolean;
  wellness_diet: boolean;
  wellness_massage: boolean;
  wellness_yoga: boolean;
  /** หน้าแรกลูกค้า (README 6.61): off = every icon in one grid like a super-app (7-Eleven); on = split into ของฉัน / เทรนออนไลน์ / เทรนออนไซด์ */
  home_groups: boolean;
  /** สมาชิกเทรนเนอร์ V2 (README 6.68): FREE/COACH/PRO, ที่นั่งลูกค้า BYO, ค่าคอมแบบ Hybrid. ร่างนโยบาย: ล็อกปิดจนกว่าจะอนุมัติ */
  trainer_v2: boolean;
}
export type SwitchKey = keyof Switches;
export const SWITCH_KEYS: SwitchKey[] = ["athlete", "client_tour", "coach_tour", "onsite", "find", "gyms", "quests", "ads", "wellness_physio", "wellness_diet", "wellness_massage", "wellness_yoga", "home_groups", "trainer_v2"];
export const isSwitchKey = (k: unknown): k is SwitchKey => typeof k === "string" && (SWITCH_KEYS as string[]).includes(k);

/** used when the table cannot be read (e.g. the migration has not run yet): the way the app ran before switches */
export const DEFAULT_SWITCHES: Switches = { athlete: true, client_tour: false, coach_tour: false, onsite: false, find: false, gyms: false, quests: false, ads: false, wellness_physio: false, wellness_diet: false, wellness_massage: false, wellness_yoga: false, home_groups: false, trainer_v2: false };

export interface SwitchInfo {
  label: string; body: string; on: string; off: string; confirmOff?: string; phase?: string;
  /** set while the feature is still being moved in from the demo: the admin can't turn it on, and it reads as off */
  locked?: string;
  /** other switches that must be on first */
  needs?: SwitchKey[];
}
/** what the admin page says about each switch */
export const SWITCH_INFO: Record<SwitchKey, SwitchInfo> = {
  athlete: {
    label: "หมวดนักกีฬา",
    body: "แพ็กเกจนักกีฬา อัปเกรดกลางแพ็กเกจ แท็บผลเลือด ความดัน และยาตามใบสั่งแพทย์ พร้อมแจ้งเตือนเมื่อค่าเกินเกณฑ์",
    on: "ลูกค้าซื้อแพ็กนักกีฬาได้ ลูกค้าแพ็กนี้เห็นแท็บสุขภาพนักกีฬา โค้ชเห็นแท็บนักกีฬาและการแจ้งเตือนผลตรวจ",
    off: "ซ่อนแพ็กเกจ เมนู และแท็บทั้งหมด ไม่รับการซื้อหรือบันทึกใหม่ ข้อมูลเดิมยังเก็บไว้ไม่ลบ เปิดกลับมาก็เห็นเหมือนเดิม",
    confirmOff: "ปิดหมวดนักกีฬา? ลูกค้าแพ็กนักกีฬาจะไม่เห็นแท็บสุขภาพนักกีฬาจนกว่าจะเปิดใหม่ ข้อมูลไม่ถูกลบ",
  },
  client_tour: {
    label: "ทัวร์ลูกค้า",
    phase: "เฟสถัดไป",
    body: "ไกด์เริ่มต้นใช้งาน 6 ภารกิจบนบัญชีจริงของลูกค้า: ทำแบบประเมิน บันทึกเซ็ต เช็คอิน ส่งรูปอาหาร ส่งคลิปตรวจฟอร์ม และทักโค้ช พร้อมไฮไลต์ปุ่มที่ต้องกดในแต่ละหน้า",
    on: "ลูกค้าที่ยังทำไม่ครบเห็นการ์ดภารกิจที่หน้าแรกและคำแนะนำข้างปุ่ม จนครบทุกข้อหรือกดซ่อน",
    off: "ไม่แสดงการ์ดและคำแนะนำ ความคืบหน้าอ่านจากข้อมูลจริง เปิดเมื่อไรก็นับต่อจากที่ทำไปแล้ว",
  },
  coach_tour: {
    label: "ทัวร์โค้ช",
    phase: "เฟสถัดไป",
    body: "ไกด์เริ่มต้นใช้งาน 6 ภารกิจสำหรับโค้ช: ส่งลิงก์เชิญ เพิ่มบัญชีรับเงิน ส่งแผนให้ลูกค้า ตรวจฟอร์ม ตอบรูปอาหาร และตอบแชท พร้อมไฮไลต์ปุ่มที่ต้องกด",
    on: "โค้ชที่ยังทำไม่ครบเห็นการ์ดภารกิจที่หน้าลูกค้าและคำแนะนำข้างปุ่ม จนครบทุกข้อหรือกดซ่อน",
    off: "ไม่แสดงการ์ดและคำแนะนำ ความคืบหน้าอ่านจากข้อมูลจริง เปิดเมื่อไรก็นับต่อจากที่ทำไปแล้ว",
  },
  onsite: {
    label: "เทรนเนอร์ที่ยิม",
    phase: "เฟส 2",
    body: "เทรนตัวต่อตัวที่ยิม: เทรนเนอร์ยืนยันตัวตน ตั้งยิมและเวลาสอน ส่งลิงก์แพ็ก 1/10/20 ครั้ง ลูกค้าจ่ายในแอป นัดเอง เช็คอินด้วยการสแกน QR ของเทรนเนอร์ เงินถอนได้ตามวันรอของระดับโค้ช",
    on: "เทรนเนอร์มีเมนู “เทรนที่ยิม” ลูกค้าที่มีแพ็กมีเมนู “เทรนที่ยิม” แอดมินตรวจตัวตนและตัดสินข้อโต้แย้งที่ หลังบ้าน → เทรนเนอร์ที่ยิม",
    off: "ซ่อนเมนูและไม่รับการขายหรือนัดใหม่ ลูกค้าที่มีแพ็กยังเห็นแพ็กของตัวเอง เงินที่ได้แล้วยังอยู่ครบ",
  },
  find: {
    label: "หาเทรนเนอร์ใกล้ตัว",
    phase: "เฟส 2",
    needs: ["onsite"],
    body: "ลูกค้าค้นหาเทรนเนอร์ที่ยืนยันตัวตนแล้วและเปิด “แสดงในหน้าหาเทรนเนอร์” ตามยิม ความเชี่ยวชาญ งบ และ “ใกล้ฉัน” (ตำแหน่งมือถือ ไม่เก็บไว้) รวมเทรนเนอร์ที่มาหาที่บ้าน แล้วซื้อแพ็กได้เองโดยไม่ต้องมีลิงก์",
    on: "ลูกค้ามีเมนู “หาเทรนเนอร์”",
    off: "ปิดหน้าค้นหา ลูกค้ายังซื้อแพ็กจากลิงก์ของเทรนเนอร์และใช้นัดเดิมได้",
  },
  gyms: {
    label: "ยิมพาร์ทเนอร์",
    phase: "เฟส 2",
    body: "ยิมมีบัญชีของตัวเอง ขายบัตรเข้ายิม บัตรเทรนเนอร์รายเดือน และ PT ของยิมในแอป เลือกนโยบายเทรนเนอร์ข้างนอกเอง และสแกนเช็คอินที่เคาน์เตอร์",
    on: "ลูกค้าและเทรนเนอร์เห็นยิมที่แอดมินเปิดขาย (หลังบ้าน → ยิม) ซื้อบัตรในแอปและสแกน QR ที่เคาน์เตอร์ได้",
    off: "ซ่อนยิมพาร์ทเนอร์จากลูกค้าและเทรนเนอร์ ไม่รับการซื้อใหม่ บัตรที่ขายไปแล้วยังสแกนได้ หน้ายิมของทีมงานยังใช้ได้ เงินของยิมยังอยู่ครบ",
  },
  quests: {
    label: "เช็คอินยิมและภารกิจ",
    phase: "เฟส 3",
    needs: ["onsite"],
    body: "ลูกค้าเช็คอินที่ยิมจริง (QR หน้าเคาน์เตอร์ยิมพันธมิตร หรือตำแหน่งมือถือ + บันทึกการฝึก) เก็บ XP เลเวล ภารกิจรายสัปดาห์/เดือน คู่หู กระดานชื่อเล่น และรางวัลจากยิมที่ใช้ที่เคาน์เตอร์",
    on: "ลูกค้ามีเมนู “ภารกิจ” (เปิดเล่นเองได้) ยิมมีจอเช็คอินหน้าเคาน์เตอร์และตั้งภารกิจของยิมได้ แอดมินตรวจเช็คอินที่ผิดปกติที่ หลังบ้าน → ภารกิจและเช็คอิน",
    off: "ซ่อนภารกิจ เลเวล และกระดาน ประวัติเช็คอินและรางวัลที่ได้แล้วยังเก็บไว้",
  },
  ads: {
    label: "ดีล แคมเปญ และโฆษณา",
    phase: "เฟส 3",
    needs: ["onsite"],
    body: "แคมเปญลดราคาที่ฟิตเป้าจัด (เทศกาล: ฟิตเป้าร่วมออกส่วนลด) โค้ดส่วนลดจากพาร์ทเนอร์ ภารกิจสปอนเซอร์ และโฆษณาที่ยิมและเทรนเนอร์ซื้อเอง (ทีมงานตรวจก่อนชำระ มีป้ายโฆษณาเสมอ)",
    on: "ลูกค้ามีเมนู “ดีลพิเศษ” และเห็นแคมเปญ/โฆษณาบนหน้าแรกเท่านั้น (หน้าค้นหาและหน้าเทรนออนไลน์ไม่มีโฆษณา) ยิมและเทรนเนอร์มีหน้า “โปรโมท” แอดมินจัดการที่ หลังบ้าน → ดีลและโฆษณา",
    off: "ซ่อนดีลและโฆษณาทั้งหมด ราคากลับเป็นราคาปกติ คูปองที่เก็บไว้ยังอยู่",
  },
  wellness_physio: {
    label: "Wellness: กายภาพบำบัด",
    phase: "เฟส 4",
    body: "นักกายภาพบำบัดที่ทีมงานตรวจใบอนุญาตประกอบวิชาชีพแล้ว รักษาที่คลินิกหรือไปหาที่บ้าน ลูกค้าเลือกแชร์ประวัติสุขภาพให้ได้ทีละนัด",
    on: "ลูกค้ามีเมนู “Wellness” เห็นและจองผู้ให้บริการหมวดนี้ที่ทีมงานเปิดไว้ (นัดในแอป จ่ายที่ร้าน) แอดมินเพิ่มและแก้ข้อมูลที่ หลังบ้าน → Wellness",
    off: "ซ่อนหมวดนี้จากลูกค้า ไม่รับนัดใหม่ นัดที่จองไว้แล้วยังอยู่ ผู้ให้บริการยังเห็นนัดของตัวเอง ข้อมูลไม่ถูกลบ",
  },
  wellness_diet: {
    label: "Wellness: โภชนาการ",
    phase: "เฟส 4",
    body: "นักกำหนดอาหารที่มีใบอนุญาต ปรึกษาที่คลินิกหรือออนไลน์ ลูกค้าเลือกแชร์ประวัติสุขภาพให้ได้ทีละนัด",
    on: "ลูกค้ามีเมนู “Wellness” เห็นและจองผู้ให้บริการหมวดนี้ที่ทีมงานเปิดไว้ (นัดในแอป จ่ายที่ร้าน) แอดมินเพิ่มและแก้ข้อมูลที่ หลังบ้าน → Wellness",
    off: "ซ่อนหมวดนี้จากลูกค้า ไม่รับนัดใหม่ นัดที่จองไว้แล้วยังอยู่ ผู้ให้บริการยังเห็นนัดของตัวเอง ข้อมูลไม่ถูกลบ",
  },
  wellness_massage: {
    label: "Wellness: นวดและฟื้นฟู",
    phase: "เฟส 4",
    body: "นวดกีฬาและคลายกล้ามเนื้อที่ร้านที่มีหนังสือรับรองผู้ให้บริการ (ที่ร้านเท่านั้น ไม่มีนวดถึงบ้าน)",
    on: "ลูกค้ามีเมนู “Wellness” เห็นและจองผู้ให้บริการหมวดนี้ที่ทีมงานเปิดไว้ (นัดในแอป จ่ายที่ร้าน) แอดมินเพิ่มและแก้ข้อมูลที่ หลังบ้าน → Wellness",
    off: "ซ่อนหมวดนี้จากลูกค้า ไม่รับนัดใหม่ นัดที่จองไว้แล้วยังอยู่ ผู้ให้บริการยังเห็นนัดของตัวเอง ข้อมูลไม่ถูกลบ",
  },
  wellness_yoga: {
    label: "Wellness: โยคะ / พิลาทิส",
    phase: "เฟส 4",
    body: "ครูโยคะและพิลาทิสตัวต่อตัว ที่สตูดิโอหรือออนไลน์ (ใบรับรองครูไม่บังคับ ถ้ามีทีมงานตรวจแล้วขึ้นป้าย)",
    on: "ลูกค้ามีเมนู “Wellness” เห็นและจองผู้ให้บริการหมวดนี้ที่ทีมงานเปิดไว้ (นัดในแอป จ่ายที่ร้าน) แอดมินเพิ่มและแก้ข้อมูลที่ หลังบ้าน → Wellness",
    off: "ซ่อนหมวดนี้จากลูกค้า ไม่รับนัดใหม่ นัดที่จองไว้แล้วยังอยู่ ผู้ให้บริการยังเห็นนัดของตัวเอง ข้อมูลไม่ถูกลบ",
  },
  home_groups: {
    label: "เมนูหน้าแรกแยกหมวด",
    phase: "หน้าตา",
    body: "ไอคอนเมนูบนหน้าแรกของลูกค้า: รวมทุกไอคอนในตารางเดียวแบบแอป 7-Eleven (ปัดซ้ายขวาทีละหน้า) หรือแยกเป็นหมวด ของฉัน / เทรนออนไลน์ / เทรนออนไซด์",
    on: "หน้าแรกแยกไอคอนเป็นหมวด ของฉัน / เทรนออนไลน์ / เทรนออนไซด์ พร้อมลิงก์โปรไฟล์โค้ชของแต่ละฝั่ง",
    off: "รวมทุกไอคอนในตารางเดียว มือถือเห็นทีละ 10 ไอคอน (2 แถว) ปัดซ้ายขวาดูหน้าถัดไป จอคอมเห็นทั้งหมด",
  },
  trainer_v2: {
    label: "สมาชิกเทรนเนอร์ V2",
    phase: "ข้อเสนอ V2",
    body: "แพ็กสมาชิกเทรนเนอร์ FREE / COACH / PRO, ที่นั่งลูกค้าของโค้ชเอง (roster / เชื่อมแอป) และค่าคอมแบบ Hybrid (ลูกค้าโค้ชเอง 0%, จากแพลตฟอร์ม 10% แพ็กแรก / 5% ต่อแพ็ก)",
    on: "เทรนเนอร์เห็นหน้าสมาชิกและซื้อแพ็กได้ ลูกค้าที่เชื่อมแอปกับโค้ช (BYO) ได้โปรแกรม อาหาร และตรวจฟอร์มโดยไม่ต้องซื้อแพ็กเกจ",
    off: "ทุกอย่างเหมือนเดิม: โค้ชออนไลน์เริ่มงานเมื่อลูกค้าซื้อแพ็กเกจ ค่าธรรมเนียมตามระดับโค้ช",
    // no longer locked in code (README 6.71): it opens only after the admin approves the prices and the fee policy
  },
};

/** the switches as the app should act on them: locked ones and ones whose prerequisite is off read as off */
export function effectiveSwitches(s: Switches): Switches {
  const out = { ...s };
  for (const k of SWITCH_KEYS) if (SWITCH_INFO[k].locked) out[k] = false;
  for (const k of SWITCH_KEYS) if (SWITCH_INFO[k].needs?.some((n) => !out[n])) out[k] = false;
  return out;
}

export type PackageTier = "standard" | "athlete";

/** Package groups clients can see and buy with these switches */
export function tiersFor(s: Pick<Switches, "athlete">): PackageTier[] {
  return s.athlete ? ["standard", "athlete"] : ["standard"];
}

/** Whether a package of this tier may be sold or started with these switches */
export function canSell(tier: string | null | undefined, s: Pick<Switches, "athlete">) {
  return (tiersFor(s) as string[]).includes(tier ?? "standard");
}

export const ATHLETE_OFF_MESSAGE = "หมวดนักกีฬายังไม่เปิดให้บริการ";
export const SWITCHES_MISSING = "ยังไม่ได้รันไฟล์ SQL 20261114000000_feature_switches.sql ใน Supabase จึงใช้ค่าเริ่มต้นอยู่";
export const GUIDES_MISSING = "ยังไม่ได้รันไฟล์ SQL 20261115000000_guides.sql ใน Supabase สวิตช์ทัวร์จึงยังเปิดไม่ได้";
export const PHASE2_MISSING = "ยังไม่ได้รันไฟล์ SQL 20261116000000_phase2_foundation.sql ใน Supabase สวิตช์เฟส 2–3 จึงยังเปิดไม่ได้";
