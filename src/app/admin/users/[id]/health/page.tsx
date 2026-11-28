import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { audit, requireAdmin } from "@/lib/admin";
import { todayISO } from "@/lib/dates";
import { loadAthlete } from "@/lib/athlete-data";
import { athleteEnabled } from "@/lib/switches";
import { INJURY_AREAS, PARQ_QUESTIONS, type InjuryArea } from "@/lib/intake";
import { SUPP_DAYS, TIMING, type Supplement } from "@/lib/supps";
import { AlertList, BpChart, LabTable, MedSummary, MedThread } from "@/components/athlete/views";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";
import type { ClientIntake } from "@/types/db";

export const metadata = { title: "ข้อมูลสุขภาพ" };

const LEVEL = { clearance: "ต้องมีใบรับรองแพทย์", review: "โค้ชต้องตรวจก่อน", adjusted: "ปรับท่าตามอาการบาดเจ็บ", clear: "พร้อมออกกำลังกาย" } as const;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5 text-[15px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="text-right">{value || "-"}</dd>
    </div>
  );
}

/** Health data is sensitive (PDPA): every view is written to the audit log */
export default async function AdminHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { admin, db } = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: user } = await db.from("profiles").select("id, full_name, role").eq("id", id).maybeSingle();
  if (!user || user.role !== "client") notFound();
  // no record of the look, no look (PDPA)
  if (!(await audit(db, admin.id, "view_health", "user", id))) throw new Error("บันทึกการเปิดดูไม่สำเร็จ จึงไม่แสดงข้อมูลสุขภาพ ลองใหม่อีกครั้ง");

  const today = todayISO();
  const [intakeRes, a, supps] = await Promise.all([
    db.from("client_intakes").select("*").eq("client_id", id).maybeSingle(),
    // athlete health (labs, blood pressure, prescriptions) is not loaded or shown while the athlete switch is off
    athleteEnabled().then((on) => (on ? loadAthlete(db, id, today) : null)),
    db.from("supplements").select("*").eq("client_id", id).eq("active", true).order("created_at"),
  ]);
  const it = intakeRes.data as ClientIntake | null;
  const authorIds = a ? [...new Set(a.notes.map((n) => n.author_id))] : [];
  const { data: authors } = authorIds.length ? await db.from("profiles").select("id, full_name").in("id", authorIds) : { data: [] };
  const names: Record<string, string> = Object.fromEntries((authors ?? []).map((x) => [x.id, x.full_name]));

  return (
    <div className="flex flex-col gap-5">
      <Link href={`/admin/users/${id}`} className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ArrowLeft size={16} aria-hidden /> {user.full_name}</Link>
      <h1 className="text-2xl font-semibold">ข้อมูลสุขภาพ: {user.full_name}</h1>
      <p className="flex items-start gap-2 rounded-[14px] bg-yellow-soft px-4 py-3 text-sm">
        <Lock size={16} className="mt-0.5 shrink-0" aria-hidden />
        ข้อมูลสุขภาพเป็นข้อมูลอ่อนไหวตาม PDPA การเปิดหน้านี้ถูกบันทึกไว้ในบันทึกการใช้งานพร้อมชื่อของคุณ เปิดเฉพาะเมื่อจำเป็น เช่น ลูกค้าขอให้ตรวจสอบ หรือมีข้อร้องเรียน
      </p>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <Panel>
          <PanelHeader title="แบบประเมิน PAR-Q+" action={it && <Badge tone={it.screening_level === "clearance" ? "red" : it.screening_level === "clear" ? "green" : "yellow"}>{LEVEL[it.screening_level]}</Badge>} />
          {!it ? <p className="p-4 text-[15px] text-muted">ยังไม่กรอก</p> : (
            <>
              <ul className="divide-y divide-line">
                {PARQ_QUESTIONS.map((q, i) => it.parq[i] && (
                  <li key={i} className="px-4 py-2 text-[15px]"><Badge tone="red">ใช่</Badge> {q}</li>
                ))}
                {!it.parq.some(Boolean) && <li className="px-4 py-2 text-[15px] text-muted">ตอบ “ไม่ใช่” ทุกข้อ</li>}
              </ul>
              <dl className="divide-y divide-line border-t border-line">
                <Row label="โรคประจำตัว" value={[...it.condition_tags, it.conditions].filter(Boolean).join(" · ")} />
                <Row label="ยาที่ทานประจำ" value={it.medications} />
                <Row label="อาการบาดเจ็บ" value={it.injuries.map((x) => `${INJURY_AREAS[x.area as InjuryArea] ?? x.area}${x.note ? ` (${x.note})` : ""}`).join(", ")} />
                <Row label="ตั้งครรภ์ / หลังคลอด" value={it.pregnant ? "ใช่" : "ไม่ใช่"} />
                <Row label="ผู้ติดต่อฉุกเฉิน" value={it.emergency_name ? `${it.emergency_name} · ${it.emergency_phone ?? ""}` : ""} />
                <Row label="ไฟล์จากแพทย์" value={`${it.medical_files.length} ไฟล์`} />
              </dl>
            </>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="อาหารเสริมที่โค้ชแนะนำ" />
          {(supps.data ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มี</p> : (
            <ul className="divide-y divide-line">
              {((supps.data ?? []) as Supplement[]).map((s) => (
                <li key={s.id} className="px-4 py-2.5 text-[15px]">{s.name} <span className="text-muted">· {s.dose} · {TIMING[s.timing]} · {SUPP_DAYS[s.days]}</span></li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {a && (a.labs.length > 0 || a.bps.length > 0 || a.meds.length > 0) && (
        <>
          <h2 className="text-lg font-semibold">สุขภาพนักกีฬา</h2>
          <AlertList alerts={a.alerts} />
          <Panel><PanelHeader title="ผลเลือด" /><LabTable labs={a.labs} sex={a.sex} fileUrls={a.fileUrls} /></Panel>
          <Panel><PanelHeader title="ความดัน 90 วัน" /><div className="p-4"><BpChart bps={a.bps} /></div></Panel>
          <Panel>
            <PanelHeader title="ยาตามใบสั่งแพทย์ (ลูกค้าบันทึกเอง)" />
            {a.meds.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มี</p> : (
              <ul className="divide-y divide-line">
                {a.meds.map((m) => (
                  <li key={m.id} className="flex flex-col gap-2 px-4 py-3">
                    <MedSummary m={m} />
                    <MedThread notes={a.notes.filter((n) => n.med_id === m.id)} meId="" names={names} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
