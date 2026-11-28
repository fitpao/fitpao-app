import { Dumbbell, FileText, ShieldAlert, Utensils } from "lucide-react";
import { getMembership } from "@/lib/subscription";
import { ClientHeader } from "@/components/trainer/client-header";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/dates";
import { signedUrlMap } from "@/lib/storage";
import { ACTIVITY, ALLERGENS, computeTargets, DIETS, EQUIPMENT, EXPERIENCE, fromRow, GOALS, INJURY_AREAS, PARQ_QUESTIONS, type Activity, type Allergen, type Diet, type Equipment, type Experience, type Goal, type InjuryArea } from "@/lib/intake";
import { approveIntake } from "@/actions/intake";
import { ButtonLink } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import type { ClientIntake } from "@/types/db";

export const metadata = { title: "แบบประเมินลูกค้า" };

const LEVEL = {
  clearance: { label: "ต้องมีใบรับรองแพทย์", tone: "red" as const, bg: "bg-red-soft" },
  review: { label: "โค้ชต้องตรวจก่อนจัดแผน", tone: "yellow" as const, bg: "bg-yellow-soft" },
  adjusted: { label: "ปรับท่าตามอาการบาดเจ็บ", tone: "yellow" as const, bg: "bg-yellow-soft" },
  clear: { label: "พร้อมออกกำลังกาย", tone: "green" as const, bg: "bg-green-soft" },
};
const STATUS = { draft: "ลูกค้ายังไม่ส่ง", submitted: "รอตรวจ", clearance: "รอใบรับรองแพทย์", approved: "อนุมัติแล้ว" } as const;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5 text-[15px]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "-"}</dd>
    </div>
  );
}

export default async function TrainerIntakePage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const { client } = await requireMyClient(clientId);
  const supabase = await createClient();
  const [{ data }, member] = await Promise.all([
    supabase.from("client_intakes").select("*").eq("client_id", clientId).maybeSingle(),
    getMembership(supabase, clientId),
  ]);
  const r = data as ClientIntake | null;

  const back = <ClientHeader clientId={clientId} name={client.full_name} athlete={member.current?.package.tier === "athlete"} />;
  if (!r) return <div className="flex flex-col gap-5">{back}<EmptyState title="ลูกค้ายังไม่ได้กรอกแบบประเมิน" body="ลูกค้าจะเห็นปุ่มเริ่มแบบประเมินที่หน้าแรก" /></div>;

  const level = LEVEL[r.screening_level];
  const goalsDone = !!(r.goal && r.weight_kg && r.height_cm && r.age && r.sex);
  const t = goalsDone ? computeTargets(fromRow(r)) : null;
  const files = await signedUrlMap(supabase, "medical-docs", r.medical_files.map((f) => f.path));
  const held = r.status === "clearance" || (r.screening_level === "clearance" && !r.clearance_received_at);

  return (
    <div className="flex flex-col gap-5">
      {back}
      <PageHeader
        title="แบบประเมินสุขภาพและเป้าหมาย"
        description={r.submitted_at ? `ส่งเมื่อ ${formatDateTime(r.submitted_at)}` : "ยังไม่ได้ส่ง"}
        action={<Badge tone={r.status === "approved" ? "green" : r.status === "clearance" ? "red" : r.status === "submitted" ? "blue" : "neutral"}>{STATUS[r.status]}</Badge>}
      />

      <section className={`flex flex-col gap-3 rounded-[10px] p-4 ${level.bg}`}>
        <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={18} aria-hidden /> {level.label}</p>
        {r.screening_reasons.length > 0 && <p className="text-[15px]">เหตุผล: {r.screening_reasons.join(", ")}</p>}
        {held && <p className="text-sm">อย่าเริ่มโปรแกรมจนกว่าจะได้รับใบรับรองแพทย์ว่าออกกำลังกายได้ (ดูไฟล์ด้านล่าง หรือขอทางแชท)</p>}
        {r.status !== "approved" && r.status !== "draft" && (
          <form action={approveIntake} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="client_id" value={clientId} />
            {r.screening_level === "clearance" && (
              <label className="flex items-center gap-2 text-[15px]">
                <input type="checkbox" name="clearance_received" className="size-4" /> ได้รับใบรับรองแพทย์แล้ว
              </label>
            )}
            <SubmitButton size="sm" data-tour="approve">อนุมัติแบบประเมิน</SubmitButton>
          </form>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <ButtonLink href={`/trainer/clients/${clientId}/programs/new?auto=1`} size="sm" variant={goalsDone ? "primary" : "secondary"} aria-disabled={!goalsDone} data-tour="new-program">
          <Dumbbell size={16} /> สร้างโปรแกรมฝึกอัตโนมัติ
        </ButtonLink>
        <ButtonLink href={`/trainer/clients/${clientId}/meal-plans/new?auto=1`} size="sm" variant="secondary" aria-disabled={!goalsDone}>
          <Utensils size={16} /> สร้างแผนอาหารอัตโนมัติ
        </ButtonLink>
        {!goalsDone && <span className="self-center text-sm text-muted">รอลูกค้ากรอกเป้าหมายให้ครบ</span>}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <Panel>
          <PanelHeader title="PAR-Q+" />
          <ol className="divide-y divide-line">
            {PARQ_QUESTIONS.map((q, i) => (
              <li key={i} className="flex items-start justify-between gap-3 px-4 py-2.5 text-[15px]">
                <span><span className="num mr-1.5 text-muted">{i + 1}.</span>{q}</span>
                {r.parq[i] ? <Badge tone="red">ใช่</Badge> : <span className="shrink-0 text-sm text-muted">ไม่ใช่</span>}
              </li>
            ))}
          </ol>
          <dl className="divide-y divide-line border-t border-line">
            <Row label="โรคประจำตัว" value={[...r.condition_tags, r.conditions].filter(Boolean).join(" · ")} />
            <Row label="ยาที่ทานประจำ" value={r.medications} />
            <Row label="ผ่าตัด / ประวัติอื่น" value={r.surgeries} />
            <Row label="ตั้งครรภ์ / คลอดภายใน 12 เดือน" value={r.pregnant ? "ใช่" : "ไม่ใช่"} />
            <Row label="อาการบาดเจ็บ" value={r.injuries.map((x) => `${INJURY_AREAS[x.area as InjuryArea] ?? x.area}${x.note ? ` (${x.note})` : ""}`).join(", ")} />
            <Row label="ผู้ติดต่อฉุกเฉิน" value={r.emergency_name ? `${r.emergency_name} · ${r.emergency_phone ?? ""}` : ""} />
          </dl>
          {r.medical_files.length > 0 && (
            <ul className="flex flex-col gap-1.5 border-t border-line p-4">
              {r.medical_files.map((f) => (
                <li key={f.path}>
                  <a href={files[f.path]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-brand-ink">
                    <FileText size={16} aria-hidden /> {f.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title="ร่างกายและเป้าหมาย" />
            <dl className="divide-y divide-line">
              <Row label="เพศ / อายุ" value={r.sex ? `${r.sex === "male" ? "ชาย" : "หญิง"} · ${r.age ?? "-"} ปี` : ""} />
              <Row label="ส่วนสูง / น้ำหนัก" value={r.height_cm ? `${Number(r.height_cm)} cm · ${Number(r.weight_kg)} kg${r.body_fat_pct != null ? ` · ไขมัน ${Number(r.body_fat_pct)}%` : ""}` : ""} />
              <Row label="เป้าหมาย" value={r.goal ? GOALS[r.goal as Goal]?.label : ""} />
              <Row label="กิจกรรม" value={r.activity ? ACTIVITY[r.activity as Activity]?.label : ""} />
              <Row label="ประสบการณ์" value={r.experience ? EXPERIENCE[r.experience as Experience] : ""} />
              <Row label="ตารางฝึก" value={r.days_per_week ? `${r.days_per_week} วัน/สัปดาห์ · ${r.session_min} นาที · ${EQUIPMENT[r.equipment as Equipment] ?? ""}` : ""} />
              <Row label="อาหาร" value={r.diet ? `${DIETS[r.diet as Diet]} · ${r.meals_per_day} มื้อ/วัน` : ""} />
              <Row label="แพ้อาหาร" value={[...r.allergies.map((a) => ALLERGENS[a as Allergen] ?? a), r.allergy_other].filter(Boolean).join(", ")} />
              <Row label="ไม่ทาน" value={r.dislikes} />
            </dl>
          </Panel>
          {t && (
            <Panel>
              <PanelHeader title="เป้าหมายพลังงานที่แนะนำ" action={<span className="num text-sm font-semibold">{t.kcal.toLocaleString("th-TH")} kcal</span>} />
              <dl className="divide-y divide-line">
                {t.steps.map((s) => <Row key={s.label} label={s.label} value={<span className="num text-sm">{s.value}</span>} />)}
              </dl>
              {t.notes.length > 0 && <ul className="flex flex-col gap-1 border-t border-line bg-yellow-soft p-4 text-sm">{t.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
