// The trainer home's "whose?" lists (README 6.43): which client, where each one stands, and where the tap goes.
export type PickFor = "intake" | "program" | "meals" | "supps";
export const PICK_TITLE: Record<PickFor, string> = { intake: "ดูแบบประเมินของใคร", program: "เขียนโปรแกรมให้ใคร", meals: "แผนอาหารของใคร", supps: "อาหารเสริมของใคร" };
const STEP: Record<string, { order: number; text: string }> = {
  submitted: { order: 0, text: "ส่งแล้ว รอคุณตรวจ" }, clearance: { order: 1, text: "รอใบรับรองแพทย์" },
  draft: { order: 2, text: "ยังทำไม่เสร็จ" }, approved: { order: 3, text: "ตรวจแล้ว" },
};
export interface PickRow { id: string; name: string; hint: string; href: string; urgent: boolean }

export function pickRows(
  what: PickFor,
  people: { id: string; name: string; online: boolean }[],
  ctx: { intake: Map<string, { status: string; at: string | null }>; asks: Set<string>; date: (iso: string) => string },
): PickRow[] {
  const gym = (id: string) => `/trainer/onsite/clients/${id}`;
  return people
    .map((p) => {
      if (what === "intake") {
        const it = ctx.intake.get(p.id);
        const step = STEP[it?.status ?? ""] ?? { order: 4, text: "ยังไม่ได้เริ่ม" };
        return { order: step.order, row: { id: p.id, name: p.name, hint: step.text + (step.order === 0 && it?.at ? ` · ${ctx.date(it.at)}` : ""), href: p.online ? `/trainer/clients/${p.id}/intake` : gym(p.id), urgent: step.order <= 1 } };
      }
      if (what === "program") return { order: 1, row: { id: p.id, name: p.name, hint: "", href: `/trainer/clients/${p.id}/programs/new`, urgent: false } };
      const ask = ctx.asks.has(p.id);
      const href = p.online ? (what === "meals" ? `/trainer/clients/${p.id}#meals` : `/trainer/clients/${p.id}/supplements`) : `${gym(p.id)}#meals`;
      return { order: ask ? 0 : 1, row: { id: p.id, name: p.name, hint: ask ? "ขอให้คุณวางแผนอาหาร รอคุณตอบ" : p.online ? "เทรนออนไลน์" : "เทรนที่ยิม", href: ask ? `/trainer/planner/${p.id}` : href, urgent: ask } };
    })
    .sort((a, b) => a.order - b.order || a.row.name.localeCompare(b.row.name, "th"))
    .map((x) => x.row);
}
