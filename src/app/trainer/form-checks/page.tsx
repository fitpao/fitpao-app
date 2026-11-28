import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { one } from "@/lib/one";
import { Avatar, Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { FormCheck, Profile } from "@/types/db";

export const metadata = { title: "ตรวจฟอร์ม" };

type Row = FormCheck & { client: Pick<Profile, "full_name"> | null };

function List({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((f) => (
        <li key={f.id}>
          <Link href={`/trainer/form-checks/${f.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <Avatar name={f.client?.full_name ?? ""} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{f.exercise_name}</span>
              <span className="text-sm text-muted">
                {f.client?.full_name} {formatDateTime(f.created_at)}
              </span>
            </span>
            {f.status === "reviewed" ? (
              <Badge tone="green">
                <span className="num">{f.score}/10</span>
              </Badge>
            ) : (
              <Badge tone="yellow">รอตรวจ</Badge>
            )}
            <ChevronRight size={18} className="text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function TrainerFormChecksPage() {
  await requireRole("trainer");
  const supabase = await createClient();
  const select = "*, client:profiles!form_checks_client_id_fkey(full_name)";
  const [pendingRes, doneRes] = await Promise.all([
    supabase.from("form_checks").select(select).eq("status", "pending").order("created_at"),
    supabase.from("form_checks").select(select).eq("status", "reviewed").order("reviewed_at", { ascending: false }).limit(20),
  ]);
  const normalize = (rows: unknown[] | null) => (rows ?? []).map((r) => ({ ...(r as Row), client: one((r as Row).client) }));
  const pending = normalize(pendingRes.data);
  const done = normalize(doneRes.data);

  return (
    <>
      <PageHeader title="ตรวจฟอร์ม" description="คลิปเก่าสุดอยู่บนสุด ลูกค้ารอนานที่สุดได้ตรวจก่อน" />
      <div className="flex flex-col gap-5">
        <Panel>
          <PanelHeader title={`รอตรวจ (${pending.length})`} />
          {pending.length ? <List rows={pending} /> : <div className="p-4"><EmptyState title="ตรวจครบทุกคลิปแล้ว" /></div>}
        </Panel>
        {done.length > 0 && (
          <Panel>
            <PanelHeader title="ตรวจล่าสุด" />
            <List rows={done} />
          </Panel>
        )}
      </div>
    </>
  );
}
