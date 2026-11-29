import { BackArrow } from "@/components/ui/back-arrow";
import { Avatar } from "@/components/ui/misc";

/**
 * Full-screen chat on phones (covers the app header and tab bar, like a messaging app);
 * on desktop it fills the content area beside the sidebar. The arrow goes back to the page the chat was opened from.
 */
export function ChatScreen({ backHref, name, sub, action, children }: { backHref: string; name: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-surface pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:h-[calc(100dvh-4.5rem)] md:bg-transparent md:pb-0">
      {/* phones: a navy bar like the rest of the app (README 6.52); desktop: plain, beside the sidebar */}
      <header className="flex h-14 shrink-0 items-center gap-2.5 bg-nav px-2 text-white max-md:[&_a]:!text-white md:mb-3 md:h-auto md:bg-transparent md:px-0 md:text-ink">
        <BackArrow fallback={backHref} light className="md:hidden" />
        <BackArrow fallback={backHref} className="max-md:hidden" />
        <Avatar name={name} size={36} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold md:text-xl">{name}</h1>
          {sub && <p className="truncate text-xs text-white/75 md:text-muted">{sub}</p>}
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
