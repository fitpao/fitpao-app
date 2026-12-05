import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/one";
import { Notices } from "@/components/onsite/notices";
import { EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "การแจ้งเตือน" };

/** the bell on the client home (README 6.71): things to do first (forms from trainers), then every notice */
export default async function ClientNoticesPage() {
  const me = await requireRole("client");
  const supabase = await createClient();
  const { data, error } = await supabase.from("client_forms").select("id, title, need_sign, trainer:profiles!client_forms_trainer_id_fkey(full_name)").eq("client_id", me.id).eq("status", "sent").order("sent_at", { ascending: false }).limit(20);
  const forms = (error ? [] : data ?? []) as unknown as { id: string; title: string; need_sign: boolean; trainer: { full_name: string } | { full_name: string }[] | null }[];
  const notices = await Notices({ userId: me.id });
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <PageHeader title="การแจ้งเตือน" />
      {forms.length > 0 && (
        <Panel>
          <PanelHeader title={`ต้องทำ (${forms.length})`} />
          <ul className="divide-y divide-line">
            {forms.map((f) => (
              <li key={f.id}>
                <Link href={`/client/forms/${f.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="min-w-0 flex-1"><b className="block truncate">กรอกแบบฟอร์ม: {f.title}</b><span className="block text-xs text-muted">{one(f.trainer)?.full_name ?? "เทรนเนอร์"}{f.need_sign ? " · ขอให้ลงชื่อ" : ""}</span></span>
                  <span className="shrink-0 rounded-full bg-brand px-3 py-1 text-sm font-semibold text-on-brand">กรอก</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {notices ?? (forms.length ? null : <EmptyState title="ยังไม่มีการแจ้งเตือน" body="เทรนเนอร์ส่งแบบฟอร์ม ออกใบเสร็จ หรือมีนัดใหม่ จะขึ้นที่นี่" />)}
    </div>
  );
}
