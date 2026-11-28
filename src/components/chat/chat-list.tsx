import Link from "next/link";
import { Building2, Laptop } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { Avatar } from "@/components/ui/misc";

export interface ChatListRow { href: string; name: string; gym: boolean; last: { body: string | null; sender_id: string; created_at: string } | null; unread: number }

/** a list of chats: the online coach's (or clients') and the ones at the gym, newest first */
export function ChatList({ rows, meId }: { rows: ChatListRow[]; meId: string }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((t) => (
        <li key={t.href}>
          <Link href={t.href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <Avatar name={t.name} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className={`truncate ${t.unread ? "font-semibold" : "font-medium"}`}>{t.name}</span>
                {t.last && <span className="num shrink-0 text-xs text-muted">{formatDateTime(t.last.created_at)}</span>}
              </span>
              <span className="flex items-center gap-1.5 text-xs text-muted">{t.gym ? <><Building2 size={13} aria-hidden /> ที่ยิม</> : <><Laptop size={13} aria-hidden /> ออนไลน์</>}</span>
              <span className={`block truncate text-sm ${t.unread ? "text-ink" : "text-muted"}`}>{t.last ? (t.last.sender_id === meId ? "คุณ: " : "") + (t.last.body ?? "ส่งรูป") : "ยังไม่มีข้อความ ทักได้เลย"}</span>
            </span>
            {t.unread > 0 && <span className="num min-w-5 rounded-full bg-red px-1.5 text-center text-xs leading-5 font-semibold text-on-accent">{t.unread}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
