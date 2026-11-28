import { BellRing, MessageSquareText } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { prefsOrDefault, type NotifyPrefs } from "@/lib/remind";
import { lineReady } from "@/lib/line";
import { makeLineCode, saveNotifyPrefs, unlinkLine } from "@/actions/notify-prefs";
import { AdminNotice } from "@/components/admin/notice";
import { PushToggle } from "@/components/notify/push-toggle";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

const Check = ({ name, on, title, hint }: { name: string; on: boolean; title: string; hint?: string }) => (
  <label className="flex cursor-pointer items-center gap-3 px-4 py-3.5">
    <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
    <input type="checkbox" name={name} defaultChecked={on} className="size-6 shrink-0 accent-[var(--color-green,#08734e)]" />
  </label>
);

/** การแจ้งเตือน (README 6.45): when to be reminded before a session at the gym, and where */
export async function NotifySettings({ userId, sp }: { userId: string; sp: { ok?: string; error?: string; code?: string } }) {
  const supabase = await createClient();
  const [{ data: row }, { data: link }] = await Promise.all([
    supabase.from("notify_prefs").select("day_before, two_hours, push, line").eq("user_id", userId).maybeSingle(),
    supabase.from("line_links").select("linked_at").eq("user_id", userId).maybeSingle(),
  ]);
  const p = prefsOrDefault(row as Partial<NotifyPrefs> | null);
  const code = sp.code && /^\d{6}$/.test(sp.code) ? sp.code : null;
  const addUrl = process.env.NEXT_PUBLIC_LINE_ADD_URL;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <PageHeader title="การแจ้งเตือน" description="เตือนก่อนนัดเทรนที่ยิม ไม่ให้ลืมนัด และไม่เสียครั้งจากการไม่มาตามนัด" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <form action={saveNotifyPrefs}>
        <Panel>
          <PanelHeader title="เตือนก่อนนัด" />
          <div className="divide-y divide-line">
            <Check name="day_before" on={p.day_before} title="ก่อนนัด 1 วัน" hint="ส่งตอน 8 โมงเช้าของวันก่อนนัด พร้อมบอกว่าเลื่อนหรือยกเลิกฟรีได้ถึงเมื่อไร" />
            <Check name="two_hours" on={p.two_hours} title="ก่อนนัด 2 ชั่วโมง" hint="เตือนเตรียมชุด น้ำ และเวลาเดินทาง" />
          </div>
          <PanelHeader title="ส่งทางไหน" />
          <div className="divide-y divide-line">
            <div className="flex items-center gap-3 px-4 py-3.5"><BellRing size={22} className="shrink-0 text-brand-ink" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-medium">ในแอปและอีเมล</span><span className="block text-sm text-muted">เปิดอยู่เสมอ</span></span><Badge tone="green">เปิด</Badge></div>
            <Check name="push" on={p.push} title="แจ้งเตือนบนมือถือ" hint="ทุกเครื่องที่เปิดไว้ด้านล่าง" />
            <Check name="line" on={p.line} title="LINE" hint={link ? "ส่งในแชท LINE ของฟิตเป้า" : "ต้องเชื่อม LINE ก่อน (ด้านล่าง)"} />
          </div>
          <div className="border-t border-line p-4"><SubmitButton>บันทึก</SubmitButton></div>
        </Panel>
      </form>
      <Panel>
        <PanelHeader title="มือถือเครื่องนี้" />
        <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
      </Panel>
      <Panel>
        <PanelHeader title="LINE" />
        <div className="flex flex-col gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <MessageSquareText size={22} className="shrink-0 text-[#06c755]" aria-hidden />
            <p className="min-w-0 flex-1 text-[15px]">{link ? "เชื่อมแล้ว ได้แจ้งเตือนในแชท LINE ของฟิตเป้า" : lineReady() ? "ยังไม่ได้เชื่อม" : "ยังไม่เปิดใช้ (ทีมงานกำลังตั้งค่า LINE)"}</p>
            {link ? (
              <form action={unlinkLine}><SubmitButton size="sm" variant="secondary" pendingText="กำลังยกเลิก…">ยกเลิกการเชื่อม</SubmitButton></form>
            ) : lineReady() && !code ? (
              <form action={makeLineCode}><SubmitButton size="sm" variant="secondary" pendingText="กำลังขอรหัส…">เชื่อม LINE</SubmitButton></form>
            ) : null}
          </div>
          {code && !link && (
            <ol className="flex list-decimal flex-col gap-1.5 rounded-xl bg-surface-2 py-3 pr-3 pl-8 text-sm">
              <li>เพิ่มเพื่อน LINE ของฟิตเป้า{addUrl ? <> — <a href={addUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-ink underline">กดเพิ่มเพื่อน</a></> : ""}</li>
              <li>พิมพ์รหัสนี้ในแชท: <b className="num text-lg tracking-widest">{code}</b> (ใช้ได้ 10 นาที)</li>
              <li>ระบบตอบกลับว่าเชื่อมแล้ว แล้วกลับมาหน้านี้</li>
            </ol>
          )}
        </div>
      </Panel>
    </div>
  );
}
