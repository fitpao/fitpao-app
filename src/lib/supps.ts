// Over-the-counter supplements: when each one is due, adherence, and safety checks against the client's health history.
// Pure functions (no I/O) so they can be unit tested; the database enforces the same restricted-substance rule.
import { addDays } from "@/lib/dates";

export type SuppTiming = "wake" | "breakfast" | "pre" | "post" | "meal" | "bed";
export type SuppDays = "daily" | "training" | "rest";

export interface Supplement {
  id: string;
  trainer_id: string;
  client_id: string;
  name: string;
  dose: string;
  timing: SuppTiming;
  days: SuppDays;
  note: string | null;
  active: boolean;
  since: string;
  stopped_on: string | null;
  created_at: string;
}
export interface SuppLog {
  supplement_id: string;
  client_id: string;
  log_date: string;
  taken_at: string;
}

export const TIMING: Record<SuppTiming, string> = {
  wake: "ตื่นนอน", breakfast: "พร้อมมื้อเช้า", pre: "ก่อนฝึก", post: "หลังฝึก", meal: "พร้อมมื้ออาหาร", bed: "ก่อนนอน",
};
export const TIMING_ORDER: SuppTiming[] = ["wake", "breakfast", "pre", "post", "meal", "bed"];
export const SUPP_DAYS: Record<SuppDays, string> = { daily: "ทุกวัน", training: "เฉพาะวันฝึก", rest: "เฉพาะวันพัก" };

/** Common picks with a usual label serving; the coach can type anything that isn't a drug or hormone */
export const SUPP_LIBRARY: { name: string; dose: string; timing: SuppTiming; days: SuppDays }[] = [
  { name: "Whey Protein", dose: "1 สกู๊ป (30 g)", timing: "post", days: "training" },
  { name: "Whey Protein Isolate", dose: "1 สกู๊ป (30 g)", timing: "post", days: "training" },
  { name: "Plant Protein", dose: "1 สกู๊ป (30 g)", timing: "post", days: "training" },
  { name: "Creatine Monohydrate", dose: "5 g", timing: "meal", days: "daily" },
  { name: "Vitamin D3", dose: "1,000 IU", timing: "breakfast", days: "daily" },
  { name: "Fish Oil (Omega-3)", dose: "2 ซอฟต์เจล", timing: "meal", days: "daily" },
  { name: "Magnesium Glycinate", dose: "200 mg", timing: "bed", days: "daily" },
  { name: "Multivitamin", dose: "1 เม็ด", timing: "breakfast", days: "daily" },
  { name: "Electrolytes", dose: "1 ซอง ผสมน้ำ 500 ml", timing: "pre", days: "training" },
  { name: "Caffeine", dose: "100–200 mg", timing: "pre", days: "training" },
  { name: "Beta-Alanine", dose: "3.2 g", timing: "meal", days: "daily" },
  { name: "Citrulline Malate", dose: "6 g", timing: "pre", days: "training" },
  { name: "Psyllium Husk (ไฟเบอร์)", dose: "5 g ผสมน้ำ 300 ml", timing: "wake", days: "daily" },
  { name: "Zinc", dose: "15 mg", timing: "meal", days: "daily" },
];

/**
 * Same rules as public.is_drug_name() / public.is_restricted_substance() in the database
 * (migration 20261111000000): text is normalised first so brand names, slang, look-alike letters
 * and invisible characters do not slip through. The database checks again on every save.
 */
const INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
const LOOKALIKE_FROM = "АВЕКМНОРСТХаеорсухіІјЈѕЅԁӏΑΒΕΗΙΚΜΝΟΡΤΧΥΖαεικνορτυχ";
const LOOKALIKE_TO = "ABEKMHOPCTXaeopcyxiIjJsSdlABEHIKMNOPTXYZaeikvoptux";
export function substanceText(text: string): string {
  const s = text.normalize("NFKC").replace(INVISIBLE, "");
  let out = "";
  for (const ch of s) {
    const i = LOOKALIKE_FROM.indexOf(ch);
    out += i >= 0 ? LOOKALIKE_TO[i] : ch;
  }
  return out.toLowerCase();
}
const collapsed = (s: string) => s.replace(/[^a-z0-9\u0e01-\u0e59]+/g, "");
const spaced = (s: string) => ` ${s.replace(/[^a-z0-9\u0e01-\u0e59]+/g, " ")} `;

const DRUG_STEMS = new RegExp(
  [
    "testosteron|เทสโทสเตอโรน|nandrolon|durabolin|trenbolon|boldenon|equipoise|oxandrolon|anavar|stanozolol|winstrol",
    "dianabol|methandrostenolon|methandienon|oxymetholon|anadrol|masteron|drostanolon|primobolan|methenolon|turinabol",
    "sustanon|proviron|mesterolon|superdrol|methasteron|halotestin|fluoxymesteron|ostarine|mk2866|ligandrol|lgd4033",
    "rad140|testolone|yk11|cardarine|gw501516|mk677|ibutamoren|clenbuterol|เคลนบู|somatropin|growthhormone|โกรทฮอร์โมน",
    "bpc157|tb500|ipamorelin|cjc1295|ghrp|hexarelin|sermorelin|tesamorelin|igf1|igflr3|aod9604|kisspeptin",
    "clomid|clomiphen|tamoxifen|nolvadex|anastrozol|arimidex|letrozol|femara|exemestan|aromasin|raloxifen|cabergolin|dostinex",
    "dinitrophenol|ephedrin|อีเฟดรีน|liothyronin|cytomel|levothyroxin|thyroxin|semaglutid|ozempic|wegovy|rybelsus|tirzepatid",
    "mounjaro|zepbound|retatrutid|liraglutid|saxenda|cagrilintid|dulaglutid|trulicity|furosemid|lasix|spironolacton",
    "hydrochlorothiazid|sibutramin|phentermin|enanthat|cypionat|decanoat|propionat|undecanoat|isocaproat",
    "ซัสตานอน|ซัสทานอน|อนาวาร์|วินสตรอล|โปรวิรอน|คลอมิด|โนวาเด็กซ์|เซมากลูไทด์|โอเซมปิก",
  ].join("|"),
);
const DRUG_TOKENS = /\b(tren|dbol|clen|hgh|hcg|hmg|dnp|sarms?|deca|primo|winny|npp|tbol|trt|igf)\b|\btest ?(e|c|p|cyp|prop|enan|enth|sus|[1-9]00|250)\b/;
const SUPP_ONLY_STEMS = /steroid|สเตียรอยด์|anabolic|อนาบอลิก|insulin|อินซูลิน|hormone|ฮอร์โมน|diuretic|ยาขับปัสสาวะ|ยาลดความอ้วน|ฉีด|inject|intramuscular/;
const SUPP_ONLY_TOKENS = /\b(var|t3|t4|im|subq)\b/;

/** A named drug, hormone, peptide, SARM or ester: never in a plan, meal, exercise or supplement */
export function isDrugName(...parts: (string | null | undefined)[]) {
  const s = substanceText(parts.filter(Boolean).join(" "));
  return DRUG_STEMS.test(collapsed(s)) || DRUG_TOKENS.test(spaced(s));
}
/** Prescription drugs, hormones, anabolic steroids, SARMs, peptides and the like never go in the supplement list */
export function isRestricted(...parts: (string | null | undefined)[]) {
  if (isDrugName(...parts)) return true;
  const s = substanceText(parts.filter(Boolean).join(" "));
  return SUPP_ONLY_STEMS.test(collapsed(s)) || SUPP_ONLY_TOKENS.test(spaced(s));
}
/** Where a client's own prescriptions go: the athlete health page, or nowhere in the platform while the athlete switch is off */
const medsHint = (athleteOn: boolean) =>
  athleteOn
    ? "ถ้าลูกค้าใช้ตามใบสั่งแพทย์ ให้ลูกค้าบันทึกเองในหน้าสุขภาพนักกีฬา แล้วโค้ชคอมเมนต์ได้"
    : "ยาตามใบสั่งแพทย์เป็นเรื่องระหว่างลูกค้ากับแพทย์ ไม่บันทึกในระบบนี้";
/** athleteOn: the admin's athlete switch (server: athleteEnabled() from @/lib/switches) */
export const planDrugMessage = (athleteOn: boolean) => `โปรแกรมและแผนอาหารใส่ชื่อยา ฮอร์โมน หรือสารควบคุมไม่ได้ ${medsHint(athleteOn)}`;
/** The database error of a *_no_drugs check, in the coach's words */
export const planError = (message: string, athleteOn: boolean) => (/_no_drugs/.test(message) ? planDrugMessage(athleteOn) : message);
type PlanText = { title?: string | null; notes?: string | null };
type ExerciseText = { name?: string | null; notes?: string | null; tempo?: string | null };
/** Same rows the database checks: the plan, each day, each exercise or meal */
export function planHasDrug(plan: PlanText & { days?: (PlanText & { exercises?: ExerciseText[]; meals?: { name?: string | null; description?: string | null }[] })[] }) {
  return (
    isDrugName(plan.title, plan.notes) ||
    (plan.days ?? []).some(
      (d) =>
        isDrugName(d.title, d.notes) ||
        (d.exercises ?? []).some((e) => isDrugName(e.name, e.notes, e.tempo)) ||
        (d.meals ?? []).some((m) => isDrugName(m.name, m.description)),
    )
  );
}
export const restrictedMessage = (athleteOn: boolean) => `รายการนี้เป็นยา ฮอร์โมน หรือสารควบคุม ใส่ในตารางอาหารเสริมไม่ได้ ${medsHint(athleteOn)}`;

/** Due on a date: active by then (not yet stopped) and matching the day type */
export function dueOn(s: Pick<Supplement, "since" | "stopped_on" | "days">, date: string, training: boolean) {
  if (s.since > date) return false;
  if (s.stopped_on && date >= s.stopped_on) return false;
  return s.days === "daily" || (s.days === "training") === training;
}

/** Supplements due on a date, in the order of the day */
export function suppsFor<T extends Supplement>(supps: T[], date: string, training: boolean): T[] {
  return supps
    .filter((s) => s.active && dueOn(s, date, training))
    .sort((a, b) => TIMING_ORDER.indexOf(a.timing) - TIMING_ORDER.indexOf(b.timing));
}

/** Taken / due over 7 days: the 7 days before `today` (coach view, today still in progress),
 *  or the last 7 days including today (client view, so today's ticks count at once) */
export function adherence(
  s: Pick<Supplement, "id" | "since" | "stopped_on" | "days">,
  logs: Pick<SuppLog, "supplement_id" | "log_date">[],
  trainingDates: Set<string>,
  today: string,
  includeToday = false,
) {
  const taken = new Set(logs.filter((l) => l.supplement_id === s.id).map((l) => l.log_date));
  let due = 0;
  let done = 0;
  for (let i = includeToday ? 6 : 7; i >= (includeToday ? 0 : 1); i--) {
    const date = addDays(today, -i);
    if (!dueOn(s, date, trainingDates.has(date))) continue;
    due++;
    if (taken.has(date)) done++;
  }
  return { due, taken: done };
}

/** Totals for a date range (monthly report) */
export function adherenceRange(
  supps: Pick<Supplement, "id" | "since" | "stopped_on" | "days">[],
  logs: Pick<SuppLog, "supplement_id" | "log_date">[],
  trainingDates: Set<string>,
  from: string,
  to: string,
) {
  const taken = new Set(logs.map((l) => `${l.supplement_id}|${l.log_date}`));
  let due = 0;
  let done = 0;
  for (let d = from; d <= to; d = addDays(d, 1))
    for (const s of supps) {
      if (!dueOn(s, d, trainingDates.has(d))) continue;
      due++;
      if (taken.has(`${s.id}|${d}`)) done++;
    }
  return { due, taken: done };
}

export interface HealthContext {
  conditionTags: string[];
  conditions: string;
  medications: string;
  parq: boolean[];
  allergies: string[];
  diet: string;
  pregnant: boolean;
}
const STIM = /caffeine|คาเฟอีน|pre.?workout|พรีเวิร์ค|fat ?burn|แฟตเบิร์น|synephrine|yohimbine|โยฮิมบิน/i;
const PROTEIN_DAIRY = /whey|เวย์|casein|เคซีน/i;

/** Safety notes for one supplement against the client's health history */
export function suppWarnings(name: string, h: HealthContext | null): string[] {
  if (!h || !name.trim()) return [];
  const out: string[] = [];
  const cond = [...h.conditionTags, h.conditions].join(" ");
  if (STIM.test(name) && (/ความดัน|หัวใจ/.test(cond) || h.parq[0])) out.push("ลูกค้ามีความดันโลหิตสูงหรือโรคหัวใจ ควรเลี่ยงคาเฟอีนและสารกระตุ้น");
  if (PROTEIN_DAIRY.test(name) && h.allergies.includes("dairy")) out.push("ลูกค้าแพ้นมวัว เปลี่ยนเป็นโปรตีนจากพืช");
  if (PROTEIN_DAIRY.test(name) && h.diet === "vegan") out.push("ลูกค้าทานวีแกน เปลี่ยนเป็นโปรตีนจากพืช");
  if (/soy|ถั่วเหลือง|plant/i.test(name) && h.allergies.includes("soy")) out.push("ลูกค้าแพ้ถั่วเหลือง ตรวจฉลากโปรตีนพืชก่อน");
  if (/fish|omega|โอเมก้า|น้ำมันปลา/i.test(name) && h.allergies.includes("fish")) out.push("ลูกค้าแพ้ปลา ใช้โอเมก้า-3 จากสาหร่ายแทน");
  if (/creatine|ครีเอทีน/i.test(name) && /ไต/.test(cond)) out.push("ลูกค้ามีประวัติโรคไต ให้แพทย์อนุมัติก่อนใช้ครีเอทีน");
  if (/fish|omega|โอเมก้า|น้ำมันปลา/i.test(name) && /warfarin|วาร์ฟาริน|ละลายลิ่มเลือด|aspirin|แอสไพริน/i.test(h.medications))
    out.push("ลูกค้าทานยาต้านการแข็งตัวของเลือด น้ำมันปลาอาจเสริมฤทธิ์ ปรึกษาแพทย์");
  if (h.pregnant) out.push("ลูกค้าตั้งครรภ์หรือให้นมบุตร ให้แพทย์อนุมัติก่อนใช้อาหารเสริมทุกชนิด");
  return out;
}
