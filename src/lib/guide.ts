/**
 * Getting-started guides ("ทัวร์ลูกค้า" / "ทัวร์โค้ช"): 6 missions each, read from the user's real data
 * (public.guide_state()), so progress is always true and nothing is simulated. Safe to import in the browser.
 *
 * Shown only while the admin has the matching switch on (client_tour / coach_tour), the user hasn't hidden it,
 * and not every mission is done yet. The highlighted buttons carry data-tour="…" attributes in the components.
 */
import type { BrandIcon } from "@/lib/brand-assets";
import type { SwitchKey } from "@/lib/features";

export type GuideRole = "client" | "trainer";

export interface ClientGuideState {
  role: "client";
  hidden: boolean;
  coach: boolean;
  /** the coach has put at least one training day in the calendar */
  workouts: boolean;
  intake: boolean;
  set: boolean;
  checkin: boolean;
  meal: boolean;
  form: boolean;
  chat: boolean;
}
export interface TrainerGuideState {
  role: "trainer";
  hidden: boolean;
  clients: number;
  bank: boolean;
  plan: boolean;
  form: boolean;
  meal: boolean;
  chat: boolean;
  first_client: string | null;
  /** a client whose assessment waits for the coach */
  intake_client: string | null;
  /** the oldest clip waiting for a review */
  pending_form: string | null;
  /** a client with a meal photo without a comment */
  photo_client: string | null;
}
export type GuideState = ClientGuideState | TrainerGuideState;

export interface GuideMission {
  key: string;
  title: string;
  /** where "ไปเลย" goes (null while there is nowhere to go yet) */
  href: string | null;
  /** the spotlight works on this pathname (and below it when prefix is set) */
  path: string | null;
  prefix?: boolean;
  /** CSS selector of the button to highlight (data-tour attribute); none = a tip at the top of the page */
  target?: string;
  tip: string;
  /** waiting for someone else (coach, client): shown instead of "ไปเลย" */
  wait: string | null;
  done: boolean;
  badge: string;
  icon: BrandIcon | "mark";
}

export const guideSwitch = (role: GuideRole): SwitchKey => (role === "client" ? "client_tour" : "coach_tour");

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown) => (typeof v === "string" && uuid.test(v) ? v : null);
const b = (v: unknown) => v === true;

/** The jsonb from guide_state() → a typed state (anything unexpected → null, so the guide simply doesn't show) */
export function parseGuideState(raw: unknown): GuideState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.role === "client")
    return { role: "client", hidden: b(r.hidden), coach: b(r.coach), workouts: b(r.workouts), intake: b(r.intake), set: b(r.set), checkin: b(r.checkin), meal: b(r.meal), form: b(r.form), chat: b(r.chat) };
  if (r.role === "trainer")
    return {
      role: "trainer", hidden: b(r.hidden), clients: Math.max(0, Number(r.clients) || 0), bank: b(r.bank), plan: b(r.plan), form: b(r.form), meal: b(r.meal), chat: b(r.chat),
      first_client: id(r.first_client), intake_client: id(r.intake_client), pending_form: id(r.pending_form), photo_client: id(r.photo_client),
    };
  return null;
}

const at = (href: string | null) => ({ href, path: href });

export function guideMissions(s: GuideState): GuideMission[] {
  if (s.role === "client") {
    const noCoach = s.coach ? null : "เชื่อมกับโค้ชก่อน กรอกรหัสเชิญที่หน้าแรก";
    const noProgram = noCoach ?? (s.workouts ? null : "รอโค้ชส่งโปรแกรมฝึกให้");
    return [
      {
        key: "intake", title: "ทำแบบประเมินสุขภาพ", ...at("/client/intake"), done: s.intake, wait: null, badge: "พร้อมเริ่ม", icon: "results",
        tip: "ตอบ PAR-Q+ และข้อมูลร่างกายให้ครบ แล้วกดส่ง โค้ชใช้ข้อมูลนี้จัดโปรแกรมและแผนอาหารให้ปลอดภัยกับคุณ",
      },
      {
        key: "set", title: "บันทึกเซ็ตแรก", ...at("/client/workouts"), target: '[data-tour="set"]', done: s.set, wait: noProgram, badge: "เซ็ตแรก", icon: "workout",
        tip: "ใส่น้ำหนักกับจำนวนครั้ง หรือกด ✓ ได้เลยถ้าทำตามที่โค้ชกำหนด (วันพักเลือกวันฝึกจากแถบวันที่ด้านบน)",
      },
      {
        key: "checkin", title: "จบการฝึกแล้วเช็คอิน", ...at("/client/workouts"), target: '[data-tour="checkin"]', done: s.checkin, wait: noProgram, badge: "ฝึกครบวันแรก", icon: "body",
        tip: "เลือกว่าวันนี้หนักแค่ไหน แล้วกดเช็คอิน โค้ชเห็นผลการฝึกของคุณทันที",
      },
      {
        key: "meal", title: "ส่งรูปอาหารให้โค้ช", ...at("/client/meals"), target: '[data-tour="meal"]', done: s.meal, wait: null, badge: "มื้อแรก", icon: "meal",
        tip: "ถ่ายรูปมื้อที่กินจริงส่งให้โค้ช โค้ชจะคอมเมนต์ใต้รูป",
      },
      {
        key: "form", title: "ส่งคลิปให้โค้ชดูฟอร์ม", ...at("/client/form-check"), target: '[data-tour="form"]', done: s.form, wait: null, badge: "คลิปแรก", icon: "formcheck",
        tip: "ถ่ายด้านข้างให้เห็นทั้งตัว แล้วส่งให้โค้ช โค้ชจะคอมเมนต์ตรงวินาทีที่ต้องแก้",
      },
      {
        key: "chat", title: "ทักทายโค้ช", ...at("/client/chat"), target: '[data-tour="chat"]', done: s.chat, wait: noCoach, badge: "คุยกับโค้ช", icon: "chat",
        tip: "พิมพ์ทักทายหรือถามอะไรก็ได้ แล้วกดส่ง",
      },
    ];
  }
  const none = s.clients > 0 ? null : "รอลูกค้าคนแรกสมัครผ่านลิงก์ของคุณ";
  const planFor = s.intake_client ?? s.first_client;
  const plan = s.intake_client ? `/trainer/clients/${s.intake_client}/intake` : s.first_client ? `/trainer/clients/${s.first_client}` : null;
  return [
    {
      key: "invite", title: "ส่งลิงก์เชิญลูกค้าคนแรก", ...at("/trainer"), target: '[data-tour="invite"]', done: s.clients > 0, wait: null, badge: "ลูกค้าคนแรก", icon: "mark",
      tip: "คัดลอกลิงก์สมัครที่มีรหัสเชิญของคุณ ส่งให้ลูกค้าทาง LINE หรือ IG สมัครแล้วจะขึ้นที่หน้านี้ทันที",
    },
    {
      key: "bank", title: "เพิ่มบัญชีรับเงิน", ...at("/trainer/earnings"), target: '[data-tour="bank"]', done: s.bank, wait: null, badge: "พร้อมรับเงิน", icon: "package",
      tip: "ใส่บัญชีธนาคารที่จะรับค่าเทรน เมื่อลูกค้าจ่ายผ่านแอปแล้วถอนเข้าบัญชีนี้ได้",
    },
    {
      // works on the client's pages: their assessment, the client page and the program builder
      key: "plan", title: "ส่งแผนให้ลูกค้า", href: plan, path: planFor ? `/trainer/clients/${planFor}` : null, prefix: true,
      target: '[data-tour="approve"], [data-tour="new-program"], [data-tour="save-program"]', done: s.plan, wait: none, badge: "แผนแรก", icon: "results",
      tip: s.intake_client
        ? "อนุมัติแบบประเมิน แล้วให้ระบบร่างโปรแกรมจากคำตอบของลูกค้า ตรวจและปรับก่อนกดส่ง"
        : "สร้างโปรแกรมฝึกแรกให้ลูกค้า ตรวจแล้วกด “บันทึกและส่งให้ลูกค้า”",
    },
    {
      key: "form", title: "ตรวจฟอร์มคลิปแรก", ...at(s.pending_form ? `/trainer/form-checks/${s.pending_form}` : null), target: '[data-tour="score"]', done: s.form,
      wait: none ?? (s.pending_form ? null : "รอลูกค้าส่งคลิปมาให้ตรวจ"), badge: "ตรวจฟอร์มแล้ว", icon: "formcheck",
      tip: "หยุดคลิปตรงจุดที่ต้องแก้แล้วพิมพ์คอมเมนต์ ให้คะแนน แล้วกดส่งผลตรวจ",
    },
    {
      key: "meal", title: "คอมเมนต์รูปอาหาร", ...at(s.photo_client ? `/trainer/clients/${s.photo_client}` : null), target: '[data-tour="meal-reply"]', done: s.meal,
      wait: none ?? (s.photo_client ? null : "รอลูกค้าส่งรูปอาหาร"), badge: "ตอบรูปอาหาร", icon: "meal",
      tip: "พิมพ์คอมเมนต์สั้น ๆ ใต้รูป ลูกค้าเห็นทันที",
    },
    {
      key: "chat", title: "ตอบแชทลูกค้า", ...at(s.first_client ? `/trainer/chat/${s.first_client}` : null), target: '[data-tour="chat"]', done: s.chat, wait: none, badge: "ตอบแชท", icon: "chat",
      tip: "ทักทายหรือตอบคำถามลูกค้า คุยกันในแอปแยกจาก LINE ส่วนตัว",
    },
  ];
}

export const guideDone = (ms: GuideMission[]) => ms.filter((m) => m.done).length;
/** the page belongs to this mission (the spotlight works here) */
export const onMissionPath = (m: Pick<GuideMission, "path" | "prefix"> | null, pathname: string) =>
  !!m?.path && (pathname === m.path || (!!m.prefix && pathname.startsWith(`${m.path}/`)));
/** the first mission the user can do now; when everything left waits for someone else, the first of those */
export const nextMission = (ms: GuideMission[]) => ms.find((m) => !m.done && !m.wait) ?? ms.find((m) => !m.done) ?? null;
/** the card and the tips show while something is left and the user hasn't hidden the guide */
export const guideVisible = (s: GuideState | null) => !!s && !s.hidden && guideDone(guideMissions(s)) < 6;
