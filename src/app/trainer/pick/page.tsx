import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { one } from "@/lib/one";
import { getSwitches } from "@/lib/switches";
import { Avatar, EmptyState, PageHeader, Panel } from "@/components/ui/misc";
import { pickRows, PICK_TITLE, type PickFor } from "@/lib/trainer-pick";

export const metadata = { title: "เลือกลูกค้า" };

/**
 * แบบประเมิน / โปรแกรม / แผนอาหาร / อาหารเสริม from the trainer home ask whose first (README 6.43), with where each
 * client stands: an assessment waiting to be checked first, a meal-plan request waiting for an answer first.
 */
export default async function PickClient({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const me = await requireRole("trainer");
  const what = (await searchParams).for as PickFor;
  if (!(what in PICK_TITLE)) notFound();
  const supabase = await createClient();
  const today = todayISO();
  const onsiteOn = (await getSwitches()).onsite;
  const [{ data: rels }, { data: packs }, { data: asks }] = await Promise.all([
    supabase.from("coaching_relationships").select("client_id, client:profiles!coaching_relationships_client_id_fkey(full_name)").eq("trainer_id", me.id).eq("status", "active"),
    onsiteOn && what !== "program"
      ? supabase.from("session_packs").select("client_id, expires_on, client:profiles!session_packs_client_id_fkey(full_name)").eq("trainer_id", me.id).eq("status", "paid").gte("expires_on", today)
      : Promise.resolve({ data: [] }),
    supabase.from("meal_planner_picks").select("client_id").eq("trainer_id", me.id).eq("status", "pending"),
  ]);
  const people = new Map<string, { name: string; online: boolean }>();
  for (const r of rels ?? []) people.set(r.client_id as string, { name: (one(r.client) as { full_name: string } | null)?.full_name ?? "", online: true });
  for (const k of (packs ?? []) as { client_id: string; client: unknown }[]) if (!people.has(k.client_id)) people.set(k.client_id, { name: (one(k.client) as { full_name: string } | null)?.full_name ?? "", online: false });
  // where each assessment stands: read with the server key for this trainer's own clients only (listed above)
  const ids = [...people.keys()];
  const intakes = what === "intake" && ids.length
    ? (((await createAdminClient().from("client_intakes").select("client_id, status, submitted_at").in("client_id", ids)).data ?? []) as { client_id: string; status: string; submitted_at: string | null }[])
    : [];
  const rows = pickRows(what, [...people].map(([id, p]) => ({ id, ...p })), {
    intake: new Map(intakes.map((i) => [i.client_id, { status: i.status, at: i.submitted_at }])),
    asks: new Set(((asks ?? []) as { client_id: string }[]).map((a) => a.client_id)),
    date: (iso: string) => formatThaiDate(iso.slice(0, 10)),
  });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/trainer" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ภาพรวม</Link>
      <PageHeader title={PICK_TITLE[what]} />
      {rows.length === 0 ? (
        <EmptyState title="ยังไม่มีลูกค้า" />
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={r.href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <Avatar name={r.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{r.name}</span>
                    <span className={`block text-sm ${r.urgent ? "font-medium text-brand-ink" : "text-muted"}`}>{r.hint}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
