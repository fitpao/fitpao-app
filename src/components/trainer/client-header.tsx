import Link from "next/link";
import { AlertTriangle, ArrowLeft, MessageCircle } from "lucide-react";
import { LEVEL, type Caution, type Level } from "@/lib/monitor";
import { Avatar, Badge } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { ClientTabs } from "./client-tabs";
import { athleteEnabled } from "@/lib/switches";

const DOT: Record<Level, string> = { red: "bg-red", yellow: "bg-yellow", green: "bg-green" };

export function LevelBadge({ level }: { level: Level }) {
  return (
    <Badge tone={level}>
      <span className={`size-1.5 rounded-full ${DOT[level]}`} aria-hidden /> {LEVEL[level].label}
    </Badge>
  );
}

/** Name, status and the tab row shared by every page about one client */
export async function ClientHeader({
  clientId, name, level, athlete, subtitle, cautions,
}: { clientId: string; name: string; level?: Level; athlete?: boolean; subtitle?: string; cautions?: Caution[] }) {
  athlete = (await athleteEnabled()) && !!athlete;
  return (
    <div className="flex flex-col gap-4">
      <header className="page-band flex flex-wrap items-center gap-3">
        <Link href="/trainer" className="hidden w-full items-center gap-1 text-sm text-white/80 hover:text-white md:inline-flex">
          <ArrowLeft size={16} aria-hidden /> ภาพรวมลูกค้า
        </Link>
        <Avatar name={name} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-[24px] leading-tight font-bold md:text-[30px]">
            <span className="min-w-0 break-words">{name || "ไม่มีชื่อ"}</span>
            {level && <LevelBadge level={level} />}
            {athlete && <Badge tone="blue">นักกีฬา</Badge>}
          </h1>
          {subtitle && <p className="mt-1 text-sm text-white/80">{subtitle}</p>}
        </div>
        <ButtonLink href={`/trainer/chat/${clientId}`} variant="secondary" size="sm">
          <MessageCircle size={16} aria-hidden /> แชท
        </ButtonLink>
      </header>
      {cautions && cautions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><AlertTriangle size={16} className="text-yellow" aria-hidden /> ข้อควรระวัง</span>
          {cautions.map((c) => <Badge key={c.text} tone={c.tone === "neutral" ? "neutral" : c.tone}>{c.text}</Badge>)}
        </div>
      )}
      <ClientTabs clientId={clientId} athlete={!!athlete} />
    </div>
  );
}
