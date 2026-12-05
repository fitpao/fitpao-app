import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { getMembership, paidNow } from "@/lib/subscription";
import { BuyFirst } from "@/components/client/buy-first";
import { createClient } from "@/lib/supabase/server";
import { byoConnected } from "@/lib/coach-access";
import { formatDateTime } from "@/lib/dates";
import { VideoUploadForm } from "@/components/client/video-upload-form";
import { exerciseLibrary } from "@/lib/exercises-data";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { FormCheck } from "@/types/db";

export const metadata = { title: "ตรวจฟอร์ม" };

export default async function ClientFormCheckPage() {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase
    .from("form_checks")
    .select("*")
    .eq("client_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(30);
  const items = (data ?? []) as FormCheck[];
  // a form check goes to the coach while a package runs (the database checks the same)
  const [member, coach] = await Promise.all([getMembership(supabase, profile.id), getMyCoach(profile.id)]);
  const paid = paidNow(member) || (await byoConnected(supabase, profile.id));

  return (
    <>
      <PageHeader title="ตรวจฟอร์ม" description="ส่งคลิปท่าฝึกให้โค้ชดู โค้ชจะคอมเมนต์ตรงวินาทีที่ต้องแก้" />
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
        {paid ? (
          <Panel className="p-4">
            <VideoUploadForm userId={profile.id} names={(await exerciseLibrary()).names} />
          </Panel>
        ) : (
          <BuyFirst coach={coach?.trainer.full_name ?? null} what="ผลตรวจฟอร์ม" expired={member.expired} />
        )}

        <Panel>
          <PanelHeader title="คลิปที่ส่งแล้ว" />
          {items.length === 0 ? (
            <p className="p-4 text-[15px] text-muted">ยังไม่เคยส่งคลิป</p>
          ) : (
            <ul className="divide-y divide-line">
              {items.map((f) => (
                <li key={f.id}>
                  <Link href={`/client/form-check/${f.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{f.exercise_name}</span>
                      <span className="text-sm text-muted">{formatDateTime(f.created_at)}</span>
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
          )}
        </Panel>
      </div>
    </>
  );
}
