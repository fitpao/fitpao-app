import { showGuide } from "@/actions/guide";
import { loadGuide } from "@/lib/guide-data";
import { guideDone, guideMissions, type GuideRole } from "@/lib/guide";
import { GuideRing } from "./guide-icon";

/** On the account page: bring back a guide the user hid (only while its switch is on and something is left) */
export async function GuideReopen({ role }: { role: GuideRole }) {
  const guide = await loadGuide(role);
  if (!guide?.hidden) return null;
  const ms = guideMissions(guide);
  const n = guideDone(ms);
  if (n >= ms.length) return null;
  return (
    <section className="flex items-center gap-3 rounded-[16px] border border-line bg-surface px-4 py-3">
      <GuideRing n={n} total={ms.length} size={40} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">ไกด์เริ่มต้นใช้งาน</p>
        <p className="text-sm text-muted">ซ่อนไว้อยู่ ทำไปแล้ว {n} จาก {ms.length} ภารกิจ</p>
      </div>
      <form action={showGuide}>
        <button type="submit" className="rounded-full border border-line px-3.5 py-1.5 text-sm font-semibold hover:bg-surface-2">แสดงอีกครั้ง</button>
      </form>
    </section>
  );
}
