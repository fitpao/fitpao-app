import { BackArrow } from "@/components/ui/back-arrow";
import { Avatar } from "@/components/ui/misc";

/**
 * Full-screen chat on phones (covers the app header and tab bar, like a messaging app);
 * on desktop it fills the content area beside the sidebar. The arrow goes back to the page the chat was opened from.
 */
export function ChatScreen({ backHref, name, sub, action, children }: { backHref: string; name: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-surface pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:h-[calc(100dvh-4.5rem)] md:bg-transparent md:pb-0">
      {/* phones: a white bar like the rest of the app (6.62; navy in 6.52–6.61); desktop: plain, beside the sidebar */}
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line bg-surface px-2 text-ink md:mb-3 md:h-auto md:border-0 md:bg-transparent md:px-0">
        <BackArrow fallback={backHref} />
        <Avatar name={name} size={36} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold md:text-xl">{name}</h1>
          {sub && <p className="truncate text-xs text-muted">{sub}</p>}
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
