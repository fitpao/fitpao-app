import Link from "next/link";
import { Bell } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { markNoticesRead } from "@/actions/onsite";
import { formatDateTime } from "@/lib/dates";
import { Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

/** unread count for a nav badge (0 if the table isn't there yet) */
export async function unreadNotices(userId: string) {
  const { count } = await createAdminClient().from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
  return count ?? 0;
}

/** the latest notices about bookings (unread ones first, bold); nothing when there are none */
export async function Notices({ userId }: { userId: string }) {
  const { data } = await createAdminClient().from("notifications").select("id, title, body, link, read_at, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(8);
  const rows = data ?? [];
  if (!rows.length) return null;
  const unread = rows.filter((r) => !r.read_at).length;
  return (
    <Panel>
      <PanelHeader title={<span className="inline-flex items-center gap-2"><Bell size={18} aria-hidden />การแจ้งเตือน{unread ? ` (ใหม่ ${unread})` : ""}</span>} action={unread ? <form action={markNoticesRead}><SubmitButton size="sm" variant="ghost">อ่านแล้วทั้งหมด</SubmitButton></form> : null} />
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id as number}>
            <Link href={(r.link as string) ?? "#"} className={`block px-4 py-2.5 text-[15px] hover:bg-surface-2 ${r.read_at ? "text-muted" : ""}`}>
              <span className={r.read_at ? "" : "font-semibold"}>{r.title as string}</span>
              {r.body && <span className="block text-sm">{r.body as string}</span>}
              <span className="block text-xs text-muted">{formatDateTime(r.created_at as string)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
