import { Trash2 } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { signedUrlMap } from "@/lib/storage";
import { deleteBodyLog } from "@/actions/body";
import { BodyLogForm } from "@/components/client/body-log-form";
import { WeightChart } from "@/components/body/weight-chart";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { BodyLog } from "@/types/db";

export const metadata = { title: "สัดส่วนร่างกาย" };

const COLS: [keyof BodyLog, string][] = [["body_fat_pct", "ไขมัน %"], ["muscle_kg", "กล้ามเนื้อ"], ["waist_cm", "เอว"], ["hip_cm", "สะโพก"]];

export default async function BodyPage() {
  const profile = await requireRole("client");
  const supabase = await createClient();
  const { data } = await supabase.from("body_logs").select("*").eq("client_id", profile.id).order("log_date", { ascending: false }).limit(60);
  const logs = (data ?? []) as BodyLog[];
  const photos = await signedUrlMap(supabase, "body-photos", logs.map((l) => l.photo_path));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สัดส่วนร่างกาย" description="ชั่งน้ำหนักตอนเช้าก่อนกินอาหาร สัปดาห์ละครั้ง โค้ชจะเห็นทันที" />
      <Panel>
        <PanelHeader title="บันทึกค่าใหม่" />
        <BodyLogForm userId={profile.id} today={todayISO()} />
      </Panel>
      <Panel>
        <PanelHeader title="น้ำหนัก" />
        <div className="p-4"><WeightChart logs={logs} /></div>
      </Panel>
      <Panel>
        <PanelHeader title="ประวัติ" />
        {logs.length === 0 ? (
          <div className="p-4"><EmptyState title="ยังไม่มีบันทึก" body="เริ่มจากน้ำหนักวันนี้ ใส่สัดส่วนอื่นหรือแนบรูปใบผล InBody ได้ถ้ามี" /></div>
        ) : (
          <ul className="divide-y divide-line">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="w-24 shrink-0 text-sm text-muted">{formatThaiDate(l.log_date, "short")}</span>
                <span className="num font-semibold">{Number(l.weight_kg)} kg</span>
                {COLS.filter(([k]) => l[k] != null).map(([k, label]) => (
                  <span key={k} className="num text-sm text-muted">{label} {Number(l[k])}</span>
                ))}
                {l.photo_path && photos[l.photo_path] && (
                  <a href={photos[l.photo_path]} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-ink">ดูใบผล</a>
                )}
                <form action={deleteBodyLog} className="ml-auto">
                  <input type="hidden" name="log_id" value={l.id} />
                  <ConfirmButton message="ลบบันทึกนี้?"><Trash2 size={16} aria-label="ลบ" /></ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
