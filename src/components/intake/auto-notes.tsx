import { ShieldAlert, Sparkles } from "lucide-react";
import type { AutoNotes } from "@/lib/intake-drafts";

/** Shown above a builder that was filled from the client's intake */
export function AutoDraftNotes({ notes, missing }: { notes: AutoNotes | null; missing: boolean }) {
  if (missing)
    return <p role="status" className="mb-4 rounded-md bg-yellow-soft px-4 py-3 text-[15px]">ลูกค้ายังกรอกเป้าหมายไม่ครบ เลยสร้างร่างอัตโนมัติไม่ได้ เริ่มจากฟอร์มว่างแทน</p>;
  if (!notes) return null;
  return (
    <section className="mb-4 flex flex-col gap-2 rounded-[10px] border border-brand/30 bg-brand-soft p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-brand-ink"><Sparkles size={16} aria-hidden /> ร่างจากแบบประเมินของลูกค้า ตรวจและแก้ได้ทุกช่องก่อนบันทึก</p>
      {notes.held && (
        <p className="flex items-start gap-2 rounded-md bg-red-soft px-3 py-2 text-ink">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden /> ลูกค้ารอใบรับรองแพทย์ ร่างนี้ใช้ความหนักต่ำ อย่าเริ่มจนกว่าจะได้รับใบรับรอง
        </p>
      )}
      <ul className="list-disc pl-5 text-ink">{notes.lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </section>
  );
}
